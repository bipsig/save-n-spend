import type { Types } from "mongoose";
import type { Effort, Routine, Sport, WorkoutExerciseBody, WorkoutKind } from "@snack-n-sweat/types";
import { CAPS } from "../constants";
import RoutineModel, { type IRoutine } from "../models/Routine";
import WorkoutModel from "../models/Workout";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES, notFound } from "../utils/messages";
import { exerciseDto, insertOwn, resolveExercises, type OwnExercise } from "./exercises";
import { checkSport } from "./workoutService";

// Routines (SNW-120 4.5): saved lists of exercises, the workout twin of usual meals. Every read
// and write filters on userId. POST /workouts with a routineId bumps `uses` (workoutService).

export const routineDto = (r: IRoutine & { _id: Types.ObjectId }): Routine => ({
    _id: String(r._id), name: r.name, kind: r.kind, sport: r.sport ?? null, minutes: r.minutes ?? null, effort: r.effort ?? null,
    exercises: r.exercises.map(exerciseDto), uses: r.uses, lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
});

type Shape = Pick<IRoutine, "kind" | "sport" | "minutes" | "effort" | "exercises">;

/** Kind, sport, minutes, effort and exercises of one of your workouts, which needs an exercise. */
const fromWorkout = async (userId: Types.ObjectId, id: string): Promise<Shape> => {
    const w = await WorkoutModel.findOne({ _id: id, userId }, { kind: 1, sport: 1, minutes: 1, effort: 1, exercises: 1 }).lean();
    if (!w) throw AppError.invalidReference("fromWorkoutId", "The workout", "workouts");
    if (!w.exercises?.length) throw new AppError(400, MESSAGES.routineNeedsExercise, { code: "invalid_input", issues: [{ path: "fromWorkoutId", message: MESSAGES.routineNeedsExercise }] });
    return { kind: w.kind, sport: w.sport ?? null, minutes: w.minutes, effort: w.effort, exercises: w.exercises };
};

export type RoutineInput = { name: string; fromWorkoutId?: string; kind?: WorkoutKind; sport?: Sport | null; minutes?: number | null; effort?: Effort | null; exercises?: WorkoutExerciseBody[] };

export const listRoutines = async (userId: Types.ObjectId): Promise<Routine[]> =>
    (await RoutineModel.find({ userId }).sort({ lastUsedAt: -1, createdAt: -1, _id: -1 }).lean()).map(routineDto);

/**
 * From a workout, or given in full; given exercises resolve as a workout's do, and a new own
 * exercise in them is saved with the routine. shortcut: the cap is counted before the write, as
 * usual meals do, so two saves at the same instant can pass 20 by one.
 */
export const createRoutine = async (userId: Types.ObjectId, input: RoutineInput): Promise<Routine> => {
    if ((await RoutineModel.countDocuments({ userId })) >= CAPS.routines) throw AppError.limitReached(MESSAGES.routinesCap);
    let shape: Shape;
    let created = new Map<string, OwnExercise>();
    if (input.fromWorkoutId) shape = await fromWorkout(userId, input.fromWorkoutId);
    else {
        const kind = input.kind!;
        const sport = input.sport ?? null;
        checkSport(kind, sport);
        const resolved = await resolveExercises(userId, input.exercises!);
        shape = { kind, sport, minutes: input.minutes ?? null, effort: input.effort ?? null, exercises: resolved.exercises };
        created = resolved.created;
    }
    const doc = { userId, name: input.name, ...shape };
    const [saved] = created.size
        ? await inTransaction(async (session) => { await insertOwn(userId, created, session); return RoutineModel.create([doc], { session }); })
        : await RoutineModel.create([doc]);
    return routineDto(saved.toObject());
};

/** Rename, or replace kind, sport, minutes, effort and exercises from a workout. `uses` stays. */
export const updateRoutine = async (userId: Types.ObjectId, id: string, patch: { name?: string; fromWorkoutId?: string }): Promise<Routine> => {
    if (!(await RoutineModel.exists({ _id: id, userId }))) throw AppError.notFound(notFound("routine"));
    const set: Partial<IRoutine> = patch.fromWorkoutId ? await fromWorkout(userId, patch.fromWorkoutId) : {};
    if (patch.name !== undefined) set.name = patch.name;
    const doc = await RoutineModel.findOneAndUpdate({ _id: id, userId }, { $set: set }, { new: true }).lean();
    if (!doc) throw AppError.notFound(notFound("routine"));
    return routineDto(doc);
};

export const deleteRoutine = async (userId: Types.ObjectId, id: string): Promise<void> => {
    const r = await RoutineModel.deleteOne({ _id: id, userId });
    if (!r.deletedCount) throw AppError.notFound(notFound("routine"));
};
