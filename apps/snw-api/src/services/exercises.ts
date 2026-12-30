import type { ClientSession, Types } from "mongoose";
import type { ExerciseMeasure, MyExercise, WorkoutExercise, WorkoutExerciseBody } from "@snack-n-sweat/types";
import { CAPS } from "../constants";
import { OWN_KEY, libraryExercise, libraryNameFor } from "../data/exercises";
import { normalizeName } from "../data/findFood";
import MyExerciseModel, { type IMyExercise } from "../models/MyExercise";
import type { IWorkoutExercise } from "../models/Workout";
import { AppError } from "../utils/AppError";
import { MESSAGES, duplicate, notFound } from "../utils/messages";

// An exercise's name, measure and bodyweight come from the server, never the phone (SNW-120 9.1):
// the library's table, the account's own exercise, or the workout's own stored entry on an edit.
// Only an own key the account doesn't have takes them from the body, and is created with it.

export type OwnExercise = { name: string; measure: ExerciseMeasure; bodyweight: boolean };
export type Problem = { path: string; message: string };

const COUNTED_IN: Record<ExerciseMeasure, string> = { reps: "reps", weight: "reps and weight", time: "time" };
const countedIn = (name: string, measure: ExerciseMeasure) => `"${name}" is counted in ${COUNTED_IN[measure]}`;

/**
 * The workout's exercises from what the phone sent. Pure. `keep` is the workout's stored list on
 * an edit; `own` is the account's own exercises by key. An unknown own key is added to `own` and
 * to `created`, so a later entry (or a later workout in a restore) with that key reads the same.
 */
export const resolveList = (entries: WorkoutExerciseBody[], own: Map<string, OwnExercise>, keep: IWorkoutExercise[], created: Map<string, OwnExercise>): { exercises: IWorkoutExercise[]; problems: Problem[] } => {
    const kept = new Map(keep.map((e) => [e.key, e]));
    const problems: Problem[] = [];
    const exercises: IWorkoutExercise[] = [];
    entries.forEach((e, i) => {
        const known: OwnExercise | undefined = kept.get(e.key) ?? libraryExercise(e.key) ?? own.get(e.key);
        let use = known;
        if (!use) {
            if (!OWN_KEY.test(e.key)) { problems.push({ path: `${i}.key`, message: MESSAGES.unknownExercise }); return; }
            if (!e.name || (e.bodyweight === undefined && e.measure !== "weight")) { problems.push({ path: `${i}.name`, message: MESSAGES.newExerciseNeeds }); return; }
            if (e.measure === "weight" && e.bodyweight) { problems.push({ path: `${i}.bodyweight`, message: MESSAGES.weightIsNotBodyweight }); return; }
            use = { name: e.name, measure: e.measure, bodyweight: e.bodyweight ?? false };
            own.set(e.key, use);
            created.set(e.key, use);
        }
        if (use.measure !== e.measure) { problems.push({ path: `${i}.measure`, message: countedIn(use.name, use.measure) }); return; }
        exercises.push({ key: e.key, name: use.name, measure: use.measure, bodyweight: use.bodyweight, sets: e.sets.map(cleanSet) });
    });
    return { exercises, problems };
};

const cleanSet = (s: { reps?: number; weightG?: number; seconds?: number }) =>
    Object.fromEntries((["reps", "weightG", "seconds"] as const).filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));

/** Why a new own name can't be used, or null: a built-in name or alias, or another own exercise's. */
export const nameProblem = (name: string, key: string, taken: Map<string, string>): string | null => {
    const lib = libraryNameFor(name);
    if (lib) return `"${lib}" is in the list already`;
    const holder = taken.get(normalizeName(name));
    if (holder !== undefined && holder !== key) return duplicate(`an exercise called "${name.trim()}"`);
    return null;
};

/** Every new own exercise's name against the list, the account's and each other's. Fills `taken`. Pure. */
export const newNameProblems = (created: Map<string, OwnExercise>, taken: Map<string, string>): { key: string; message: string }[] => {
    const out: { key: string; message: string }[] = [];
    for (const [key, c] of created) {
        const p = nameProblem(c.name, key, taken);
        if (p) out.push({ key, message: p });
        else taken.set(normalizeName(c.name), key);
    }
    return out;
};

/** Account own exercises' names, normalised, to their key. */
const takenNames = async (userId: Types.ObjectId, names: string[]): Promise<Map<string, string>> => {
    const rows = await MyExerciseModel.find({ userId, nameKey: { $in: names.map(normalizeName) } }, { key: 1, nameKey: 1 }).lean();
    return new Map(rows.map((r) => [r.nameKey, r.key]));
};

const invalid = (issues: Problem[]) => new AppError(400, issues[0].message, { code: "invalid_input", issues: issues.slice(0, 20) });

export type Resolved = { exercises: IWorkoutExercise[]; created: Map<string, OwnExercise> };

/** A create's or an edit's exercises, checked against the account, or a 400 naming the first problem. */
export const resolveExercises = async (userId: Types.ObjectId, entries: WorkoutExerciseBody[], keep: IWorkoutExercise[] = []): Promise<Resolved> => {
    const keptKeys = new Set(keep.map((e) => e.key));
    const ownKeys = entries.map((e) => e.key).filter((k) => OWN_KEY.test(k) && !keptKeys.has(k));
    const docs = ownKeys.length ? await MyExerciseModel.find({ userId, key: { $in: ownKeys } }, { key: 1, name: 1, measure: 1, bodyweight: 1 }).lean() : [];
    const created = new Map<string, OwnExercise>();
    const { exercises, problems } = resolveList(entries, new Map(docs.map((d) => [d.key, { name: d.name, measure: d.measure, bodyweight: d.bodyweight }])), keep, created);
    if (!problems.length && created.size) {
        const index = new Map(entries.map((e, i) => [e.key, i]));
        const taken = await takenNames(userId, [...created.values()].map((c) => c.name));
        for (const p of newNameProblems(created, taken)) problems.push({ path: `${index.get(p.key)}.name`, message: p.message });
    }
    if (problems.length) throw invalid(problems.map((p) => ({ path: `exercises.${p.path}`, message: p.message })));
    return { exercises, created };
};

/** Saves new own exercises inside the caller's transaction, counting toward the cap. */
export const insertOwn = async (userId: Types.ObjectId, created: Map<string, OwnExercise>, session: ClientSession): Promise<void> => {
    if (!created.size) return;
    if ((await MyExerciseModel.countDocuments({ userId }, { session })) + created.size > CAPS.myExercises) throw AppError.limitReached(MESSAGES.myExercisesCap);
    await MyExerciseModel.insertMany([...created].map(([key, c]) => ({ userId, key, name: c.name, nameKey: normalizeName(c.name), measure: c.measure, bodyweight: c.bodyweight })), { session, ordered: true });
};

export const exerciseDto = (e: IWorkoutExercise): WorkoutExercise => ({ key: e.key, name: e.name, measure: e.measure, bodyweight: e.bodyweight, sets: e.sets.map(cleanSet) });

export const myExerciseDto = (e: IMyExercise): MyExercise => ({ key: e.key, name: e.name, measure: e.measure, bodyweight: e.bodyweight, updatedAt: e.updatedAt.toISOString() });

export const listMyExercises = async (userId: Types.ObjectId): Promise<MyExercise[]> =>
    (await MyExerciseModel.find({ userId }).sort({ nameKey: 1, key: 1 }).lean()).map(myExerciseDto);

/** Creates one, or renames it. Its measure and bodyweight never change: history would mix kinds of sets. */
export const putMyExercise = async (userId: Types.ObjectId, key: string, input: OwnExercise): Promise<MyExercise> => {
    const name = input.name.trim();
    const current = await MyExerciseModel.findOne({ userId, key }).lean();
    if (current && (current.measure !== input.measure || current.bodyweight !== input.bodyweight)) throw invalid([{ path: "measure", message: MESSAGES.measureFixed }]);
    if (!current && input.measure === "weight" && input.bodyweight) throw invalid([{ path: "bodyweight", message: MESSAGES.weightIsNotBodyweight }]);
    const clash = nameProblem(name, key, await takenNames(userId, [name]));
    if (clash) throw invalid([{ path: "name", message: clash }]);
    if (!current && (await MyExerciseModel.countDocuments({ userId })) >= CAPS.myExercises) throw AppError.limitReached(MESSAGES.myExercisesCap);
    const doc = await MyExerciseModel.findOneAndUpdate(
        { userId, key },
        { $set: { name, nameKey: normalizeName(name) }, $setOnInsert: { measure: input.measure, bodyweight: input.bodyweight } },
        { new: true, upsert: true },
    ).lean();
    return myExerciseDto(doc!);
};

/** Gone from the picker. Workouts keep the name they were saved with, and an edit keeps it (resolveList's `keep`). */
export const deleteMyExercise = async (userId: Types.ObjectId, key: string): Promise<void> => {
    const r = await MyExerciseModel.deleteOne({ userId, key });
    if (!r.deletedCount) throw AppError.notFound(notFound("exercise of yours"));
};
