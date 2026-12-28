import type { Types } from "mongoose";
import type { Effort, Page, Sport, Workout, WorkoutKind } from "../contract";
import { CAPS } from "../constants";
import WeightModel from "../models/Weight";
import WorkoutModel, { type IWorkout } from "../models/Workout";
import { SPORT_NEEDED, SPORT_ONLY_FOR_SPORT } from "../schemas/workoutSchema";
import { AppError } from "../utils/AppError";
import { notFound } from "../utils/messages";
import { dayKeyInZone } from "../utils/timezone";
import { activityFor, burnedKcal } from "./activities";

export const workoutDto = (w: IWorkout & { _id: Types.ObjectId }): Workout => ({
    _id: String(w._id), day: w.day, at: w.at.toISOString(), kind: w.kind, sport: w.sport ?? null, minutes: w.minutes, effort: w.effort,
    note: w.note ?? null, activityCode: w.activityCode ?? null, met10: w.met10 ?? null, weightGUsed: w.weightGUsed ?? null,
    weightDayUsed: w.weightDayUsed ?? null, kcalBurned: w.kcalBurned ?? null, clientId: w.clientId,
    createdAt: w.createdAt.toISOString(), updatedAt: w.updatedAt.toISOString(),
});

type Shape = { kind: WorkoutKind; sport: Sport | null; effort: Effort; minutes: number; day: string };

const checkSport = (kind: WorkoutKind, sport: Sport | null): void => {
    if (kind === "sport" && !sport) throw new AppError(400, SPORT_NEEDED, { code: "invalid_input", issues: [{ path: "sport", message: SPORT_NEEDED }] });
    if (kind !== "sport" && sport) throw new AppError(400, SPORT_ONLY_FOR_SPORT, { code: "invalid_input", issues: [{ path: "sport", message: SPORT_ONLY_FOR_SPORT }] });
};

/**
 * The stored estimate for a workout: the Compendium activity for its kind, sport and effort, and
 * the latest weight on or before its day. No weight, or Other: no estimate (never a default weight).
 */
export const estimate = async (userId: Types.ObjectId, w: Shape): Promise<Pick<IWorkout, "activityCode" | "met10" | "weightGUsed" | "weightDayUsed" | "kcalBurned">> => {
    const activity = activityFor(w.kind, w.sport, w.effort);
    if (!activity) return { activityCode: null, met10: null, weightGUsed: null, weightDayUsed: null, kcalBurned: null };
    const weight = await WeightModel.findOne({ userId, day: { $lte: w.day } }).sort({ day: -1 }).lean();
    return {
        activityCode: activity.code,
        met10: activity.met10,
        weightGUsed: weight?.weightG ?? null,
        weightDayUsed: weight?.day ?? null,
        kcalBurned: weight ? burnedKcal(activity.met10, weight.weightG, w.minutes) : null,
    };
};

const PER_DAY = `You can log up to ${CAPS.workoutsPerDay} workouts a day`;
const SAVED = "This workout is already saved";

const checkDayCap = async (userId: Types.ObjectId, day: string, except?: Types.ObjectId): Promise<void> => {
    const n = await WorkoutModel.countDocuments({ userId, day, ...(except ? { _id: { $ne: except } } : {}) });
    if (n >= CAPS.workoutsPerDay) throw AppError.limitReached(PER_DAY);
};

export type WorkoutInput = { clientId: string; at: Date; kind: WorkoutKind; sport?: Sport | null; minutes: number; effort: Effort; note?: string | null };

export const createWorkout = async (userId: Types.ObjectId, zone: string, input: WorkoutInput): Promise<Workout> => {
    const sport = input.sport ?? null;
    checkSport(input.kind, sport);
    const day = dayKeyInZone(input.at, zone);
    await checkDayCap(userId, day);
    const est = await estimate(userId, { kind: input.kind, sport, effort: input.effort, minutes: input.minutes, day });
    try {
        const doc = await WorkoutModel.create({ userId, day, at: input.at, kind: input.kind, sport, minutes: input.minutes, effort: input.effort, note: input.note ?? null, clientId: input.clientId, ...est });
        return workoutDto(doc.toObject());
    }
    catch (err) {
        if ((err as { code?: number }).code === 11000) throw new AppError(409, SAVED, { code: "duplicate" });
        throw err;
    }
};

/** Editing works the estimate out again, with the latest weight on or before its (maybe new) day. */
export const updateWorkout = async (userId: Types.ObjectId, zone: string, id: string, patch: Partial<Omit<WorkoutInput, "clientId">>): Promise<Workout> => {
    const current = await WorkoutModel.findOne({ _id: id, userId }).lean();
    if (!current) throw AppError.notFound(notFound("workout"));
    const kind = patch.kind ?? current.kind;
    const sport = patch.sport !== undefined ? patch.sport : patch.kind && patch.kind !== "sport" ? null : current.sport;
    checkSport(kind, sport ?? null);
    const at = patch.at ?? current.at;
    const day = patch.at ? dayKeyInZone(patch.at, zone) : current.day;
    if (day !== current.day) await checkDayCap(userId, day, current._id);
    const next = { kind, sport: sport ?? null, effort: patch.effort ?? current.effort, minutes: patch.minutes ?? current.minutes, day };
    const est = await estimate(userId, next);
    const note = patch.note !== undefined ? patch.note : current.note;
    const doc = await WorkoutModel.findOneAndUpdate({ _id: id, userId }, { $set: { ...next, at, note, ...est } }, { new: true }).lean();
    if (!doc) throw AppError.notFound(notFound("workout"));
    return workoutDto(doc);
};

export const deleteWorkout = async (userId: Types.ObjectId, id: string): Promise<void> => {
    const r = await WorkoutModel.deleteOne({ _id: id, userId });
    if (!r.deletedCount) throw AppError.notFound(notFound("workout"));
};

export const listWorkouts = async (userId: Types.ObjectId, q: { from: string; to: string; page: number; limit: number }): Promise<Page<Workout>> => {
    const filter = { userId, day: { $gte: q.from, $lte: q.to } };
    const [rows, total] = await Promise.all([
        WorkoutModel.find(filter).sort({ day: -1, at: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
        WorkoutModel.countDocuments(filter),
    ]);
    return { items: rows.map(workoutDto), page: q.page, limit: q.limit, hasNextPage: q.page * q.limit < total, total };
};
