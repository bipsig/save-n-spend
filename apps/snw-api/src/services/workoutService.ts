import type { ClientSession, Types } from "mongoose";
import type { Effort, Page, Sport, Workout, WorkoutExerciseBody, WorkoutKind } from "@snack-n-sweat/types";
import { CAPS } from "../constants";
import RoutineModel from "../models/Routine";
import WeightModel from "../models/Weight";
import WorkoutModel, { type IWorkout, type IWorkoutExercise } from "../models/Workout";
import { SPORT_NEEDED, SPORT_ONLY_FOR_SPORT } from "../schemas/workoutSchema";
import { AppError } from "../utils/AppError";
import { MESSAGES, notFound } from "../utils/messages";
import { inTransaction } from "../utils/inTransaction";
import { addDays, dayKeyInZone } from "../utils/timezone";
import { activityFor, burnedKcal, variantFor } from "./activities";
import { exerciseDto, insertOwn, resolveExercises, type Resolved } from "./exercises";

export const workoutDto = (w: IWorkout & { _id: Types.ObjectId }): Workout => ({
    _id: String(w._id), day: w.day, at: w.at.toISOString(), kind: w.kind, sport: w.sport ?? null, minutes: w.minutes, effort: w.effort,
    note: w.note ?? null, activityCode: w.activityCode ?? null, met10: w.met10 ?? null, weightGUsed: w.weightGUsed ?? null,
    weightDayUsed: w.weightDayUsed ?? null, kcalBurned: w.kcalBurned ?? null, clientId: w.clientId,
    exercises: (w.exercises ?? []).map(exerciseDto), createdAt: w.createdAt.toISOString(), updatedAt: w.updatedAt.toISOString(),
});

type Shape = { kind: WorkoutKind; sport: Sport | null; effort: Effort; minutes: number; day: string; exercises?: IWorkoutExercise[] };

export const checkSport = (kind: WorkoutKind, sport: Sport | null): void => {
    if (kind === "sport" && !sport) throw new AppError(400, SPORT_NEEDED, { code: "invalid_input", issues: [{ path: "sport", message: SPORT_NEEDED }] });
    if (kind !== "sport" && sport) throw new AppError(400, SPORT_ONLY_FOR_SPORT, { code: "invalid_input", issues: [{ path: "sport", message: SPORT_ONLY_FOR_SPORT }] });
};

/**
 * The stored estimate for a workout: the Compendium activity for its kind, sport and effort (and,
 * for Gym, whether every exercise is bodyweight), and the latest weight on or before its day. No
 * weight, or Other: no estimate (never a default weight). Sets and reps never change it.
 */
export const estimate = async (userId: Types.ObjectId, w: Shape): Promise<Pick<IWorkout, "activityCode" | "met10" | "weightGUsed" | "weightDayUsed" | "kcalBurned">> => {
    const activity = activityFor(w.kind, w.sport, w.effort, variantFor(w.kind, w.exercises));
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

const checkDayCap = async (userId: Types.ObjectId, day: string, except?: Types.ObjectId): Promise<void> => {
    const n = await WorkoutModel.countDocuments({ userId, day, ...(except ? { _id: { $ne: except } } : {}) });
    if (n >= CAPS.workoutsPerDay) throw AppError.limitReached(MESSAGES.workoutsPerDayCap);
};

export type WorkoutInput = { clientId: string; at: Date; kind: WorkoutKind; sport?: Sport | null; minutes: number; effort: Effort; note?: string | null; exercises?: WorkoutExerciseBody[]; routineId?: string };

/** A routine started this workout: one more use. Not the user's: 404, and the transaction saves nothing. */
const useRoutine = async (userId: Types.ObjectId, id: string, session: ClientSession): Promise<void> => {
    const r = await RoutineModel.updateOne({ _id: id, userId }, { $inc: { uses: 1 }, $set: { lastUsedAt: new Date() } }, { session });
    const message = notFound("routine");
    if (!r.matchedCount) throw new AppError(404, message, { issues: [{ path: "routineId", message }] });
};

/** Runs the write alone, or in one transaction with the new own exercises and the routine's use when there are any. */
const withOwn = <T>(userId: Types.ObjectId, resolved: Resolved | null, write: (session?: ClientSession) => Promise<T>, routineId?: string): Promise<T> =>
    resolved?.created.size || routineId
        ? inTransaction(async (session) => {
            if (resolved) await insertOwn(userId, resolved.created, session);
            if (routineId) await useRoutine(userId, routineId, session);
            return write(session);
        })
        : write();

export const createWorkout = async (userId: Types.ObjectId, zone: string, input: WorkoutInput): Promise<Workout> => {
    const sport = input.sport ?? null;
    checkSport(input.kind, sport);
    const day = dayKeyInZone(input.at, zone);
    await checkDayCap(userId, day);
    const resolved = input.exercises?.length ? await resolveExercises(userId, input.exercises) : null;
    const exercises = resolved?.exercises;
    const est = await estimate(userId, { kind: input.kind, sport, effort: input.effort, minutes: input.minutes, day, exercises });
    const doc = { userId, day, at: input.at, kind: input.kind, sport, minutes: input.minutes, effort: input.effort, note: input.note ?? null, clientId: input.clientId, ...(exercises ? { exercises } : {}), ...est };
    try {
        const [saved] = await withOwn(userId, resolved, (session) => WorkoutModel.create([doc], { session }), input.routineId);
        return workoutDto(saved.toObject());
    }
    catch (err) {
        const e = err as { code?: number; keyPattern?: Record<string, unknown> };
        if (e.code === 11000 && e.keyPattern?.clientId) throw new AppError(409, MESSAGES.workoutSaved, { code: "duplicate" });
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
    // Absent leaves the stored list (a 0.2.0 phone's edit); [] clears it.
    const resolved = patch.exercises === undefined ? null : await resolveExercises(userId, patch.exercises, current.exercises ?? []);
    const exercises = resolved ? resolved.exercises : current.exercises ?? [];
    const est = await estimate(userId, { ...next, exercises });
    const note = patch.note !== undefined ? patch.note : current.note;
    const update = {
        $set: { ...next, at, note, ...est, ...(resolved && exercises.length ? { exercises } : {}) },
        ...(resolved && !exercises.length ? { $unset: { exercises: 1 } } : {}),
    };
    const doc = await withOwn(userId, resolved, (session) => WorkoutModel.findOneAndUpdate({ _id: id, userId }, update, { new: true, session }).lean());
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

/**
 * Your newest workout of a kind that has an exercise, on or after the day 60 days ago, or null
 * (Repeat, SNW-120 9.1). One read on the {userId, day} index, over the last 60 days only.
 */
export const latestWorkout = async (userId: Types.ObjectId, zone: string, kind: WorkoutKind): Promise<Workout | null> => {
    const since = addDays(dayKeyInZone(new Date(), zone), -CAPS.latestDays);
    const w = await WorkoutModel.findOne({ userId, kind, day: { $gte: since }, "exercises.0": { $exists: true } })
        .sort({ day: -1, at: -1, _id: -1 }).hint({ userId: 1, day: -1 }).lean();
    return w ? workoutDto(w) : null;
};
