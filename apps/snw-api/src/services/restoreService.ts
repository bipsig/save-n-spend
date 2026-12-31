import { Types } from "mongoose";
import type { Nutrients, OwnNutrients, TargetKinds } from "@snack-n-sweat/types";
import { CAPS } from "../constants";
import DayModel from "../models/Day";
import MealModel, { type IMealItem } from "../models/Meal";
import MyFoodModel from "../models/MyFood";
import RoutineModel from "../models/Routine";
import UserModel from "../models/User";
import UsualMealModel from "../models/UsualMeal";
import WeightModel from "../models/Weight";
import WorkoutModel from "../models/Workout";
import { ENTRY_SCHEMAS, MAX_RESTORE_ENTRIES, RESTORED, pick } from "../schemas/restoreSchema";
import { kindsWithoutTarget } from "../schemas/nutrientFields";
import { SPORT_NEEDED, SPORT_ONLY_FOR_SPORT } from "../schemas/workoutSchema";
import { parseOptions, type z } from "../schemas/z";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES } from "../utils/messages";
import { addDays, dayKeyInZone } from "../utils/timezone";
import { activityFor, burnedKcal, variantFor } from "./activities";
import { newNameProblems, resolveList, type OwnExercise } from "./exercises";
import { OWN_KEY } from "../data/exercises";
import { normalizeName } from "../data/findFood";
import MyExerciseModel from "../models/MyExercise";
import { EXPORT_APP, EXPORT_VERSION } from "./exportService";
import { ownNutrientsDto, withNutrients } from "./mealService";
import type { OwnFigure } from "./nutrients";
import { kindsFor, nutrientMap } from "../utils/dto";

// Restore from a file (SNW-56, ruling Q11): adds what the account lacks and never changes what it
// has. Meals and workouts by clientId, weights and water by day, usual meals and routines by name, your figures
// and your own exercises by key, goals only when none was ever set, nutrient targets only when the account has none. The account's email, name, zone, consent log and
// reports are never read from the file. Every entry is checked first and one bad one refuses the
// file; then everything goes in one transaction, or nothing does. Nothing from the file is logged.

type Counts = Record<(typeof RESTORED)[number], number>;
/** `nameClashes`: the file's own exercises not made because the account uses the name under another key (SNW-127). */
export type RestoreResult = { added: Counts & { goals: boolean; nutrientTargets: boolean }; skipped: Counts; nameClashes: number };

const zero = (): Counts => ({ meals: 0, workouts: 0, weights: 0, water: 0, usualMeals: 0, myFoods: 0, myExercises: 0, routines: 0 });

const refuse = (message: string, code: "invalid_input" | "limit_reached" = "invalid_input") =>
    new AppError(code === "limit_reached" ? 409 : 400, message, { code });

/** "1 entry in this file isn't valid" / "3 entries in this file aren't valid", so nothing was added. */
export const invalidEntries = (n: number): string =>
    `${n === 1 ? "1 entry in this file isn't" : `${n.toLocaleString("en-IN")} entries in this file aren't`} valid, so nothing was added`;

export const RESTORE_MESSAGES = {
    saveNSpend: "That's a Save n Spend backup, not a Snack n Sweat export",
    notOurs: "That file isn't a Snack n Sweat export",
    newer: "That export is from a newer Snack n Sweat. Update the app, then restore it",
    tooMany: `That file has more than ${MAX_RESTORE_ENTRIES.toLocaleString("en-IN")} entries, so nothing was added`,
    capped: (cap: string) => `${cap}, so nothing was added`,
} as const;

/** What the file is: ours (any version up to this one), a Save n Spend backup, or something else. Pure. */
export const checkFile = (file: Record<string, unknown>): void => {
    if (file.app === EXPORT_APP) {
        if (typeof file.version === "number" && file.version > EXPORT_VERSION) throw refuse(RESTORE_MESSAGES.newer);
        return;
    }
    // Save n Spend's backup: `version`, `exportedAt` and its own collections, no `app`.
    if (file.app === undefined && (Array.isArray(file.transactions) || Array.isArray(file.accounts))) throw refuse(RESTORE_MESSAGES.saveNSpend);
    // A 0.1.x export: no `app` yet, but its date and meals.
    if (file.app === undefined && typeof file.exportedAt === "string" && Array.isArray(file.meals)) return;
    throw refuse(RESTORE_MESSAGES.notOurs);
};

type Parsed = {
    meals: z.output<typeof ENTRY_SCHEMAS.meals>[];
    workouts: z.output<typeof ENTRY_SCHEMAS.workouts>[];
    weights: z.output<typeof ENTRY_SCHEMAS.weights>[];
    water: z.output<typeof ENTRY_SCHEMAS.water>[];
    usualMeals: z.output<typeof ENTRY_SCHEMAS.usualMeals>[];
    myFoods: z.output<typeof ENTRY_SCHEMAS.myFoods>[];
    myExercises: z.output<typeof ENTRY_SCHEMAS.myExercises>[];
    routines: z.output<typeof ENTRY_SCHEMAS.routines>[];
    goals: z.output<typeof ENTRY_SCHEMAS.goals> | null;
    nutrientTargets: Nutrients | null;
    nutrientTargetKinds: TargetKinds | null;
};

/** Every entry against its route's rules, plus the rules the services add (sport, future days). Pure. */
export const parseEntries = (file: Record<string, unknown>, today: string): Parsed => {
    const sections = RESTORED.map((s) => [s, file[s] === undefined ? [] : file[s]] as const);
    for (const [, list] of sections) if (!Array.isArray(list)) throw refuse(RESTORE_MESSAGES.notOurs);
    if (sections.reduce((n, [, list]) => n + (list as unknown[]).length, 0) > MAX_RESTORE_ENTRIES) throw new AppError(413, RESTORE_MESSAGES.tooMany, { code: "body_too_large" });

    const issues: { path: string; message: string }[] = [];
    const out: Record<string, unknown[]> = {};
    for (const [section, list] of sections) {
        out[section] = [];
        (list as unknown[]).forEach((entry, i) => {
            const r = ENTRY_SCHEMAS[section].safeParse(pick(section, entry), parseOptions);
            let problem = r.success ? null : r.error.issues[0]?.message ?? "That entry isn't valid";
            if (r.success && (section === "workouts" || section === "routines")) {
                const w = r.data as { kind: string; sport?: string | null };
                if (w.kind === "sport" && !w.sport) problem = SPORT_NEEDED;
                if (w.kind !== "sport" && w.sport) problem = SPORT_ONLY_FOR_SPORT;
            }
            if (r.success && (section === "weights" || section === "water") && (r.data as { day: string }).day > addDays(today, 1)) problem = MESSAGES.futureDay;
            if (problem) issues.push({ path: `${section}.${i}`, message: problem });
            else out[section].push(r.data);
        });
    }
    let goals: Parsed["goals"] = null;
    const fileGoals = (file.user as { goals?: unknown } | undefined)?.goals;
    if (fileGoals !== undefined && fileGoals !== null) {
        const r = ENTRY_SCHEMAS.goals.safeParse(pick("goals", fileGoals), parseOptions);
        if (r.success) goals = r.data;
        else issues.push({ path: "user.goals", message: r.error.issues[0]?.message ?? "That entry isn't valid" });
    }
    let nutrientTargets: Parsed["nutrientTargets"] = null;
    const fileTargets = (file.user as { nutrientTargets?: unknown } | undefined)?.nutrientTargets;
    if (fileTargets !== undefined && fileTargets !== null) {
        const r = ENTRY_SCHEMAS.nutrientTargets.safeParse(pick("nutrientTargets", fileTargets), parseOptions);
        if (r.success) nutrientTargets = r.data as Nutrients;
        else issues.push({ path: "user.nutrientTargets", message: r.error.issues[0]?.message ?? "That entry isn't valid" });
    }
    // SNW-113: checked against the file's own targets, so a kind never stands without its number.
    let nutrientTargetKinds: Parsed["nutrientTargetKinds"] = null;
    const fileKinds = (file.user as { nutrientTargetKinds?: unknown } | undefined)?.nutrientTargetKinds;
    if (fileKinds !== undefined && fileKinds !== null) {
        const r = ENTRY_SCHEMAS.nutrientTargetKinds.safeParse(pick("nutrientTargetKinds", fileKinds), parseOptions);
        const lone = r.success ? kindsWithoutTarget(fileTargets as Nutrients | undefined, r.data)[0] : undefined;
        if (r.success && !lone) nutrientTargetKinds = r.data as TargetKinds;
        else issues.push({ path: "user.nutrientTargetKinds", message: lone?.message ?? (!r.success ? r.error.issues[0]?.message : undefined) ?? "That entry isn't valid" });
    }
    if (issues.length) throw new AppError(400, invalidEntries(issues.length), { code: "invalid_input", issues: issues.slice(0, 20) });
    return { ...(out as Omit<Parsed, "goals" | "nutrientTargets" | "nutrientTargetKinds">), goals, nutrientTargets, nutrientTargetKinds };
};

/** The first of each key in the file; later ones count as already here. */
const firstBy = <T>(list: T[], key: (t: T) => string): { kept: T[]; repeats: number } => {
    const seen = new Set<string>();
    const kept = list.filter((t) => (seen.has(key(t)) ? false : (seen.add(key(t)), true)));
    return { kept, repeats: list.length - kept.length };
};

const perDay = async (model: typeof MealModel | typeof WorkoutModel, userId: Types.ObjectId, days: string[]): Promise<Map<string, number>> => {
    if (!days.length) return new Map();
    const rows = await (model as typeof MealModel).aggregate<{ _id: string; n: number }>([{ $match: { userId, day: { $in: days } } }, { $group: { _id: "$day", n: { $sum: 1 } } }]);
    return new Map(rows.map((r) => [r._id, r.n]));
};

const checkPerDay = (existing: Map<string, number>, adding: string[], cap: number, message: string): void => {
    const counts = new Map(existing);
    for (const d of adding) counts.set(d, (counts.get(d) ?? 0) + 1);
    if ([...counts.values()].some((n) => n > cap)) throw refuse(RESTORE_MESSAGES.capped(message), "limit_reached");
};

/** The latest weight on or before `day` in a day-sorted list, as `estimate()` reads it. */
const weightOn = (sorted: { day: string; weightG: number }[], day: string): { day: string; weightG: number } | null => {
    let lo = 0;
    let hi = sorted.length - 1;
    let found: { day: string; weightG: number } | null = null;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid].day <= day) { found = sorted[mid]; lo = mid + 1; }
        else hi = mid - 1;
    }
    return found;
};

const total = (items: IMealItem[]) => items.reduce((s, i) => s + i.kcal, 0);

export const restore = async (userIdText: string, zone: string, file: Record<string, unknown>): Promise<RestoreResult> => {
    checkFile(file);
    const userId = new Types.ObjectId(userIdText);
    const parsed = parseEntries(file, dayKeyInZone(new Date(), zone));
    const skipped = zero();

    const meals = firstBy(parsed.meals, (m) => m.clientId);
    const workouts = firstBy(parsed.workouts, (w) => w.clientId);
    const weights = firstBy(parsed.weights, (w) => w.day);
    const water = firstBy(parsed.water, (w) => w.day);
    const usuals = firstBy(parsed.usualMeals, (u) => u.name.trim().toLowerCase());
    const myFoods = firstBy(parsed.myFoods, (f) => f.key);
    const myExercises = firstBy(parsed.myExercises, (e) => e.key);
    const routines = firstBy(parsed.routines, (r) => r.name.trim().toLowerCase());

    const [mealIds, workoutIds, weightDays, waterDays, usualNames, foodKeys, user, accountWeights, accountOwn, routineNames] = await Promise.all([
        MealModel.find({ userId, clientId: { $in: meals.kept.map((m) => m.clientId) } }, { clientId: 1 }).lean(),
        WorkoutModel.find({ userId, clientId: { $in: workouts.kept.map((w) => w.clientId) } }, { clientId: 1 }).lean(),
        WeightModel.find({ userId, day: { $in: weights.kept.map((w) => w.day) } }, { day: 1 }).lean(),
        DayModel.find({ userId, day: { $in: water.kept.map((w) => w.day) } }, { day: 1 }).lean(),
        UsualMealModel.find({ userId }, { name: 1 }).lean(),
        MyFoodModel.find({ userId }, { key: 1, kcalPerUnit: 1, nutrientsPerUnit: 1 }).lean(),
        UserModel.findById(userId).select("goals nutrientTargets").lean(),
        WeightModel.find({ userId }, { day: 1, weightG: 1 }).sort({ day: 1 }).lean(),
        MyExerciseModel.find({ userId }, { key: 1, name: 1, nameKey: 1, measure: 1, bodyweight: 1 }).lean(),
        RoutineModel.find({ userId }, { name: 1 }).lean(),
    ]);

    const missing = <T>(list: { kept: T[]; repeats: number }, have: Set<string>, key: (t: T) => string, section: keyof Counts): T[] => {
        const add = list.kept.filter((t) => !have.has(key(t)));
        skipped[section] = list.repeats + list.kept.length - add.length;
        return add;
    };
    const addMeals = missing(meals, new Set(mealIds.map((m) => m.clientId)), (m) => m.clientId, "meals");
    const addWorkouts = missing(workouts, new Set(workoutIds.map((w) => w.clientId)), (w) => w.clientId, "workouts");
    const addWeights = missing(weights, new Set(weightDays.map((w) => w.day)), (w) => w.day, "weights");
    const addWater = missing(water, new Set(waterDays.map((w) => w.day)), (w) => w.day, "water");
    const addUsuals = missing(usuals, new Set(usualNames.map((u) => u.name.trim().toLowerCase())), (u) => u.name.trim().toLowerCase(), "usualMeals");
    const addFoods = missing(myFoods, new Set(foodKeys.map((f) => f.key)), (f) => f.key, "myFoods");
    const addOwn = missing(myExercises, new Set(accountOwn.map((e) => e.key)), (e) => e.key, "myExercises");
    const addRoutines = missing(routines, new Set(routineNames.map((r) => r.name.trim().toLowerCase())), (r) => r.name.trim().toLowerCase(), "routines");

    // Exercises as a normal save resolves them, the account's own exercises and then the file's;
    // an own key neither has is made from the workout's snapshot. Own exercises go in first.
    const ownExercises = new Map<string, OwnExercise>(accountOwn.map((e) => [e.key, { name: e.name, measure: e.measure, bodyweight: e.bodyweight }]));
    const newOwn = new Map<string, OwnExercise>();
    const ownPath = new Map<string, string>();
    for (const e of addOwn) {
        ownExercises.set(e.key, { name: e.name, measure: e.measure, bodyweight: e.bodyweight });
        newOwn.set(e.key, ownExercises.get(e.key)!);
        ownPath.set(e.key, `myExercises.${parsed.myExercises.indexOf(e)}`);
    }
    const exerciseIssues: { path: string; message: string }[] = [];
    const workoutExercises = addWorkouts.map((w) => {
        const at = `workouts.${parsed.workouts.indexOf(w)}.exercises`;
        const before = new Set(newOwn.keys());
        const entries = w.exercises ?? [];
        const { exercises, problems } = resolveList(entries, ownExercises, [], newOwn);
        for (const p of problems) exerciseIssues.push({ path: `${at}.${p.path}`, message: p.message });
        for (const k of newOwn.keys()) if (!before.has(k)) ownPath.set(k, `${at}.${entries.findIndex((e) => e.key === k)}.name`);
        // A past workout keeps the name it was saved with (design 4.4); measure and bodyweight stay the
        // own exercise's. With no problems, `exercises` lines up with `entries`; with any, restore refuses.
        return problems.length ? exercises : exercises.map((x, j) => (OWN_KEY.test(x.key) && entries[j].name ? { ...x, name: entries[j].name } : x));
    });
    // A routine's exercises resolve the same way, so an own key only a routine names is made too.
    const routineExercises = addRoutines.map((r) => {
        const at = `routines.${parsed.routines.indexOf(r)}.exercises`;
        const before = new Set(newOwn.keys());
        const { exercises, problems } = resolveList(r.exercises, ownExercises, [], newOwn);
        for (const p of problems) exerciseIssues.push({ path: `${at}.${p.path}`, message: p.message });
        for (const k of newOwn.keys()) if (!before.has(k)) ownPath.set(k, `${at}.${r.exercises.findIndex((e) => e.key === k)}.name`);
        return exercises;
    });
    const taken = new Map(accountOwn.map((e) => [e.nameKey, e.key]));
    // SNW-127: a new own exercise whose name the account already uses under another key is skipped,
    // not refused. The workouts and routines that hold it keep its key and the name they were saved with.
    let nameClashes = 0;
    for (const [key, e] of newOwn) {
        const holder = taken.get(normalizeName(e.name));
        if (holder !== undefined && holder !== key) {
            newOwn.delete(key);
            nameClashes++;
        }
    }
    for (const p of newNameProblems(newOwn, taken)) exerciseIssues.push({ path: ownPath.get(p.key)!, message: p.message });
    if (exerciseIssues.length) throw new AppError(400, invalidEntries(exerciseIssues.length), { code: "invalid_input", issues: exerciseIssues.slice(0, 20) });
    if (accountOwn.length + newOwn.size > CAPS.myExercises) throw refuse(RESTORE_MESSAGES.capped(`You can keep up to ${CAPS.myExercises} of your own exercises`), "limit_reached");

    // The same caps as a normal save, counted with what the account already has.
    const mealDays = addMeals.map((m) => dayKeyInZone(m.eatenAt, zone));
    const workoutDays = addWorkouts.map((w) => dayKeyInZone(w.at, zone));
    const [mealsByDay, workoutsByDay] = await Promise.all([perDay(MealModel, userId, [...new Set(mealDays)]), perDay(WorkoutModel, userId, [...new Set(workoutDays)])]);
    checkPerDay(mealsByDay, mealDays, CAPS.mealsPerDay, MESSAGES.mealsPerDayCap);
    checkPerDay(workoutsByDay, workoutDays, CAPS.workoutsPerDay, MESSAGES.workoutsPerDayCap);
    if (usualNames.length + addUsuals.length > CAPS.usualMeals) throw refuse(RESTORE_MESSAGES.capped(MESSAGES.usualMealsCap), "limit_reached");
    if (foodKeys.length + addFoods.length > CAPS.myFoods) throw refuse(RESTORE_MESSAGES.capped(MESSAGES.myFoodsCap), "limit_reached");
    if (routineNames.length + addRoutines.length > CAPS.routines) throw refuse(RESTORE_MESSAGES.capped(`You can keep up to ${CAPS.routines} routines`), "limit_reached");

    // Burned estimates as a normal save works them out, with the weights this restore adds too.
    const weightsAfter = [...accountWeights.map((w) => ({ day: w.day, weightG: w.weightG })), ...addWeights].sort((a, b) => a.day.localeCompare(b.day));
    const g = user?.goals;
    const neverSetGoals = !g || [g.kcalTarget, g.workoutsPerWeek, g.targetWeightG, g.waterGlasses].every((v) => v === null || v === undefined);
    const goals = neverSetGoals && parsed.goals && Object.values(parsed.goals).some((v) => v !== null) ? parsed.goals : null;

    const targets = parsed.nutrientTargets && Object.keys(parsed.nutrientTargets).length && !Object.keys(nutrientMap(user?.nutrientTargets)).length ? parsed.nutrientTargets : null;

    // Nutrients as a normal save works them out, with the account's own figures and then the
    // file's new ones; any nutrients the file's meals carry were never read (`pick`).
    const own = new Map<string, OwnFigure>(addFoods.map((f) => [f.key, { kcalPerUnit: f.kcalPerUnit, nutrientsPerUnit: ownNutrientsDto(f.nutrientsPerUnit as OwnNutrients | null | undefined) }]));
    for (const f of foodKeys) own.set(f.key, { kcalPerUnit: f.kcalPerUnit, nutrientsPerUnit: nutrientMap(f.nutrientsPerUnit) });
    const mealNutrients = await Promise.all(addMeals.map((m) => withNutrients(m.items, own)));

    await inTransaction(async (session) => {
        const opts = { session, ordered: true } as const;
        if (addMeals.length) {
            await MealModel.insertMany(addMeals.map((m, i) => ({
                userId, day: mealDays[i], eatenAt: m.eatenAt, slot: m.slot, text: m.text ?? null, parser: m.parser,
                items: mealNutrients[i].items, kcal: total(m.items), nutrients: mealNutrients[i].nutrients, clientId: m.clientId,
            })), opts);
        }
        if (newOwn.size) {
            await MyExerciseModel.insertMany([...newOwn].map(([key, e]) => ({ userId, key, name: e.name, nameKey: normalizeName(e.name), measure: e.measure, bodyweight: e.bodyweight })), opts);
        }
        if (addWorkouts.length) {
            await WorkoutModel.insertMany(addWorkouts.map((w, i) => {
                const day = workoutDays[i];
                const sport = w.sport ?? null;
                const exercises = workoutExercises[i];
                const activity = activityFor(w.kind, sport, w.effort, variantFor(w.kind, exercises));
                const weight = activity ? weightOn(weightsAfter, day) : null;
                return {
                    userId, day, at: w.at, kind: w.kind, sport, minutes: w.minutes, effort: w.effort, note: w.note ?? null, clientId: w.clientId,
                    ...(exercises.length ? { exercises } : {}),
                    activityCode: activity?.code ?? null, met10: activity?.met10 ?? null, weightGUsed: weight?.weightG ?? null, weightDayUsed: weight?.day ?? null,
                    kcalBurned: activity && weight ? burnedKcal(activity.met10, weight.weightG, w.minutes) : null,
                };
            }), opts);
        }
        if (addWeights.length) await WeightModel.insertMany(addWeights.map((w) => ({ userId, day: w.day, weightG: w.weightG, at: new Date() })), opts);
        if (addWater.length) await DayModel.insertMany(addWater.map((w) => ({ userId, day: w.day, waterGlasses: w.glasses })), opts);
        if (addUsuals.length) {
            await UsualMealModel.insertMany(addUsuals.map((u) => ({
                userId, name: u.name, items: u.items, kcal: total(u.items), uses: u.uses ?? 0, lastUsedAt: u.lastUsedAt ? new Date(u.lastUsedAt) : null,
            })), opts);
        }
        if (addFoods.length) {
            await MyFoodModel.insertMany(addFoods.map((f) => {
                const nutrients = ownNutrientsDto(f.nutrientsPerUnit as OwnNutrients | null | undefined);
                return { userId, key: f.key, label: f.label, unit: f.unit, grams: f.grams ?? null, kcalPerUnit: f.kcalPerUnit, ...(nutrients ? { nutrientsPerUnit: nutrients } : {}) };
            }), opts);
        }
        if (addRoutines.length) {
            await RoutineModel.insertMany(addRoutines.map((r, i) => ({
                userId, name: r.name, kind: r.kind, sport: r.sport ?? null, minutes: r.minutes ?? null, effort: r.effort ?? null,
                exercises: routineExercises[i], uses: r.uses ?? 0, lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt) : null,
            })), opts);
        }
        if (goals) await UserModel.updateOne({ _id: userId }, { $set: { goals } }, { session });
        if (targets) await UserModel.updateOne({ _id: userId }, { $set: { nutrientTargets: targets, nutrientTargetKinds: kindsFor(targets, parsed.nutrientTargetKinds) } }, { session });
    });

    return {
        added: { meals: addMeals.length, workouts: addWorkouts.length, weights: addWeights.length, water: addWater.length, usualMeals: addUsuals.length, myFoods: addFoods.length, myExercises: newOwn.size, routines: addRoutines.length, goals: !!goals, nutrientTargets: !!targets },
        skipped,
        nameClashes,
    };
};
