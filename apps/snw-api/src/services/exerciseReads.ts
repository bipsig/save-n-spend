import type { Types } from "mongoose";
import type { ExerciseHistory, ExerciseMeasure, ExerciseSet, ExerciseStat } from "@snack-n-sweat/types";
import type { ExerciseSessions } from "./highlightSnapshotMath";
import { CAPS } from "../constants";
import { libraryExercise } from "../data/exercises";
import MyExerciseModel from "../models/MyExercise";
import WorkoutModel, { type IWorkoutExercise } from "../models/Workout";
import { bestOf, volumeOf } from "./exerciseMath";
import { exerciseDto, type OwnExercise } from "./exercises";

// GET /exercises/stats and GET /exercises/:key/history (SNW-120 9.3), built in Node from the
// workouts that hold exercises, because "best" depends on the measure. The builders are pure.

/** A workout as these reads project it. */
export type Held = { _id: Types.ObjectId; day: string; at: Date; exercises?: IWorkoutExercise[] };

/** An exercise as it is now: the list's, your own exercise's, else the newest workout's snapshot. */
const currentOf = (key: string, own: Map<string, OwnExercise>, newest: IWorkoutExercise): OwnExercise => {
    const c = libraryExercise(key) ?? own.get(key) ?? newest;
    return { name: c.name, measure: c.measure, bodyweight: c.bodyweight };
};

type Done = { workoutId: string; day: string; at: Date; sets: ExerciseSet[] };

/** The best set over sessions given newest first, and its day; a full tie keeps the earliest. */
const bestOver = (measure: ExerciseMeasure, sessions: Done[]): { best: ExerciseSet | null; bestDay: string | null } => {
    let best: ExerciseSet | null = null;
    let bestDay: string | null = null;
    for (let i = sessions.length - 1; i >= 0; i--) {
        const b = bestOf(measure, sessions[i].sets);
        if (b && (!best || bestOf(measure, [best, b]) !== best)) { best = b; bestDay = sessions[i].day; }
    }
    return { best, bestDay };
};

/**
 * One exercise's sessions from workouts given newest first, counting only the sessions in its
 * current measure (an own key deleted and made again with another measure would mix kinds of sets).
 */
type Found = { w: Held; e: IWorkoutExercise }[];

/** Each key's entries, in the order of `held`; keys in the order they first appear. */
const byKey = (held: Held[]): Map<string, Found> => {
    const out = new Map<string, Found>();
    for (const w of held) for (const e of w.exercises ?? []) {
        const list = out.get(e.key);
        if (list) list.push({ w, e });
        else out.set(e.key, [{ w, e }]);
    }
    return out;
};

/** `snapshot` names a key that is neither the list's nor yours when `found` may not hold its newest workout. */
const sessionsOf = (key: string, found: Found | undefined, own: Map<string, OwnExercise>, snapshot?: IWorkoutExercise): { current: OwnExercise; done: Done[] } | null => {
    if (!found?.length) return null;
    const current = currentOf(key, own, snapshot ?? found[0].e);
    const done = found.filter(({ e }) => e.measure === current.measure).map(({ w, e }) => ({ workoutId: String(w._id), day: w.day, at: w.at, sets: exerciseDto(e).sets }));
    return { current, done };
};

/** One row per exercise ever logged, last done first. Pure; `held` is newest first. */
export const buildStats = (held: Held[], own: Map<string, OwnExercise>): ExerciseStat[] => {
    return [...byKey(held)].flatMap(([key, found]) => {
        const s = sessionsOf(key, found, own);
        if (!s?.done.length) return [];
        const { current, done } = s;
        return [{
            key, name: current.name, measure: current.measure, bodyweight: current.bodyweight,
            sessions: done.length, firstDay: done[done.length - 1].day, lastDay: done[0].day, lastSets: done[0].sets,
            ...bestOver(current.measure, done),
        }];
    });
};

/** One row of the PDF's Exercises table (SNW-120 16.3). `sets` counts every set; `volume` is volumeOf's, in the measure's unit. */
export type ReportExercise = { key: string; name: string; measure: ExerciseMeasure; sessions: number; sets: number; best: ExerciseSet | null; volume: number };

/**
 * GET /exercises/stats's rows over the workouts of a range: the same name, measure, sessions and
 * best, plus the sets and volume there; most sessions first, last done first on a tie. Pure;
 * `held` is the range's workouts newest first, `newest` the newest snapshot of each key that is
 * neither the list's nor yours, which can be after the range.
 */
export const buildReportExercises = (held: Held[], own: Map<string, OwnExercise>, newest: Map<string, IWorkoutExercise>): ReportExercise[] =>
    [...byKey(held)].flatMap(([key, found]) => {
        const s = sessionsOf(key, found, own, newest.get(key));
        if (!s?.done.length) return [];
        const { current, done } = s;
        return [{
            key, name: current.name, measure: current.measure, sessions: done.length,
            sets: done.reduce((n, d) => n + d.sets.length, 0),
            best: bestOver(current.measure, done).best,
            volume: done.reduce((n, d) => n + volumeOf(current.measure, d.sets), 0),
        }];
    }).sort((a, b) => b.sessions - a.sessions);

/**
 * One exercise's sessions in [from, to], newest first, at most 2,000; `best` over all time. Pure;
 * `held` is newest first. Null when the key is not in the list, not yours and in no workout.
 */
export const buildHistory = (key: string, held: Held[], own: Map<string, OwnExercise>, from: string, to: string): ExerciseHistory | null => {
    const s = sessionsOf(key, byKey(held).get(key), own);
    const known = libraryExercise(key) ?? own.get(key);
    if (!s && !known) return null;
    const current = s?.current ?? { name: known!.name, measure: known!.measure };
    const done = s?.done ?? [];
    const inRange = done.filter((d) => d.day >= from && d.day <= to);
    return {
        key, name: current.name, measure: current.measure,
        sessions: inRange.slice(0, CAPS.historySessions).map((d) => ({
            workoutId: d.workoutId, day: d.day, at: d.at.toISOString(), sets: d.sets, best: bestOf(current.measure, d.sets), volume: volumeOf(current.measure, d.sets),
        })),
        ...bestOver(current.measure, done),
        truncated: inRange.length > CAPS.historySessions,
    };
};

/** Each exercise's sessions in its current measure, oldest first, with its current name, as the
 *  stats count them. Pure; `held` is newest first. */
export const buildSessions = (held: Held[], own: Map<string, OwnExercise>): ExerciseSessions[] =>
    [...byKey(held)].flatMap(([key, found]) => {
        const s = sessionsOf(key, found, own);
        if (!s?.done.length) return [];
        return [{ key, name: s.current.name, measure: s.current.measure, sessions: s.done.map((d) => ({ day: d.day, at: d.at.getTime(), sets: d.sets })).reverse() }];
    });

const NEWEST = { day: -1, at: -1, _id: -1 } as const;
/**
 * Gym, Yoga and Other workouts that hold an exercise (the kinds the phone offers exercises on). Exercises kept on a workout edited to another kind
 * stay stored but aren't counted (SNW-135). The `exercises.0` clause is the partial index's own
 * filter: without it the history read can't use `userId_1_exercises.key_1_day_-1`. The stats read
 * has no `exercises.key` to match, so it plans on `userId_1_day_-1` and filters the rest.
 */
const HOLDS = { "exercises.0": { $exists: true }, kind: { $in: ["gym", "yoga", "other"] } } as const;

/** shortcut: one projected read of every workout with exercises (about 1 MB for a heavy 5 years); a stored per-exercise summary if Diagnostics shows it slow on Render. */
export const exerciseStats = async (userId: Types.ObjectId): Promise<ExerciseStat[]> => {
    const [held, own] = await Promise.all([
        WorkoutModel.find({ userId, ...HOLDS }, { day: 1, at: 1, exercises: 1 }).sort(NEWEST).lean<Held[]>(),
        MyExerciseModel.find({ userId }, { key: 1, name: 1, measure: 1, bodyweight: 1 }).lean(),
    ]);
    return buildStats(held, new Map(own.map((e) => [e.key, { name: e.name, measure: e.measure, bodyweight: e.bodyweight }])));
};

/** shortcut: reads every session of the exercise, not just the range, for the all-time best; bounded by the workouts a person logs. */
export const exerciseHistory = async (userId: Types.ObjectId, key: string, from: string, to: string): Promise<ExerciseHistory | null> => {
    const [held, mine] = await Promise.all([
        WorkoutModel.find({ userId, "exercises.key": key, ...HOLDS }, { day: 1, at: 1, exercises: { $elemMatch: { key } } }).sort(NEWEST).lean<Held[]>(),
        MyExerciseModel.findOne({ userId, key }, { key: 1, name: 1, measure: 1, bodyweight: 1 }).lean(),
    ]);
    const own = new Map(mine ? [[mine.key, { name: mine.name, measure: mine.measure, bodyweight: mine.bodyweight }]] : []);
    return buildHistory(key, held, own, from, to);
};

type Earlier = { _id: { key: string; measure: ExerciseMeasure }; top: number; count: number; first: string };

/**
 * Per key and measure, the sessions before `before` with a counted set, summed up in the database
 * as `exerciseBests` reads them: the top figure (weight for `weight`; else reps or seconds, sets
 * with added weight left out, as `bestOf`), how many, and the first day.
 */
const earlierSessions = (userId: Types.ObjectId, keys: string[], before: string) => WorkoutModel.aggregate<Earlier>([
    { $match: { userId, ...HOLDS, "exercises.key": { $in: keys }, day: { $lt: before } } },
    { $project: { _id: 0, day: 1, exercises: 1 } },
    { $unwind: "$exercises" },
    { $match: { "exercises.key": { $in: keys } } },
    { $project: {
        day: 1, key: "$exercises.key", measure: "$exercises.measure",
        value: { $max: { $map: {
            input: { $filter: { input: "$exercises.sets", as: "s", cond: { $or: [{ $eq: ["$exercises.measure", "weight"] }, { $eq: [{ $type: "$$s.weightG" }, "missing"] }] } } },
            as: "s",
            in: { $ifNull: [{ $switch: { branches: [{ case: { $eq: ["$exercises.measure", "weight"] }, then: "$$s.weightG" }, { case: { $eq: ["$exercises.measure", "reps"] }, then: "$$s.reps" }], default: "$$s.seconds" } }, 0] },
        } } },
    } },
    { $match: { value: { $ne: null } } },
    { $group: { _id: { key: "$key", measure: "$measure" }, top: { $max: "$value" }, count: { $sum: 1 }, first: { $min: "$day" } } },
]);

/**
 * The exercises done from `from` to `to`, each with its sessions in that window and the earlier
 * ones summed up (the highlights' exercise_best). One read of the window's workouts; only when it
 * holds an exercise, a grouped read of those exercises' earlier sessions on the partial index, so
 * the reply is a few rows however long the history.
 */
export const recentExerciseSessions = async (userId: Types.ObjectId, from: string, to: string): Promise<ExerciseSessions[]> => {
    const recent = await WorkoutModel.find({ userId, ...HOLDS, day: { $gte: from, $lte: to } }, { day: 1, at: 1, exercises: 1 }).sort(NEWEST).lean<Held[]>();
    const keys = [...new Set(recent.flatMap((w) => (w.exercises ?? []).map((e) => e.key)))];
    if (!keys.length) return [];
    const [earlier, own] = await Promise.all([
        earlierSessions(userId, keys, from),
        MyExerciseModel.find({ userId, key: { $in: keys.filter((k) => k.startsWith("m:")) } }, { key: 1, name: 1, measure: 1, bodyweight: 1 }).lean(),
    ]);
    // The window holds each key's newest workout, so its current measure and name are the same as over the whole history.
    return buildSessions(recent, new Map(own.map((e) => [e.key, { name: e.name, measure: e.measure, bodyweight: e.bodyweight }]))).map((e) => {
        const p = earlier.find((r) => r._id.key === e.key && r._id.measure === e.measure);
        return p ? { ...e, earlier: { top: p.top, count: p.count, first: p.first } } : e;
    });
};

/** GET /export/report's Exercises rows for [from, to], and the count GET /export/report/size gives. */
export const exerciseReport = async (userId: Types.ObjectId, from: string, to: string): Promise<ReportExercise[]> => {
    const [held, mine] = await Promise.all([
        WorkoutModel.find({ userId, day: { $gte: from, $lte: to }, ...HOLDS }, { day: 1, at: 1, exercises: 1 }).sort(NEWEST).lean<Held[]>(),
        MyExerciseModel.find({ userId }, { key: 1, name: 1, measure: 1, bodyweight: 1 }).lean(),
    ]);
    const own = new Map(mine.map((e) => [e.key, { name: e.name, measure: e.measure, bodyweight: e.bodyweight }]));
    // An own exercise deleted since is named by its newest workout, as the stats name it; one read each.
    const gone = [...new Set(held.flatMap((w) => (w.exercises ?? []).map((e) => e.key)))].filter((k) => !libraryExercise(k) && !own.has(k));
    const newest = new Map<string, IWorkoutExercise>();
    await Promise.all(gone.map(async (key) => {
        const w = await WorkoutModel.findOne({ userId, "exercises.key": key, ...HOLDS }, { exercises: { $elemMatch: { key } } }).sort(NEWEST).lean<Held>();
        if (w?.exercises?.[0]) newest.set(key, w.exercises[0]);
    }));
    return buildReportExercises(held, own, newest);
};
