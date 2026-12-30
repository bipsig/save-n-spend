import type { Writable } from "stream";
import type { Types } from "mongoose";
import type { Model } from "mongoose";
import ConsentLogModel from "../models/ConsentLog";
import DayModel from "../models/Day";
import FeedbackModel from "../models/Feedback";
import MealModel from "../models/Meal";
import MyExerciseModel from "../models/MyExercise";
import MyFoodModel from "../models/MyFood";
import RoutineModel from "../models/Routine";
import UserModel from "../models/User";
import UsualMealModel from "../models/UsualMeal";
import WeightModel from "../models/Weight";
import WorkoutModel from "../models/Workout";
import { NUTRIENTS } from "../data/nutrients";
import { userDto } from "../utils/dto";
import { myExerciseDto } from "./exercises";
import { mealDto, myFoodDto, usualMealDto } from "./mealService";
import { routineDto } from "./routineService";
import { workoutDto } from "./workoutService";

// GET /export (design 4.2): every document of the user, minus internal ids and the password
// hash, written out per collection with a cursor as it is read, so a big account is never held
// in memory at once (design 6.2, bounded work). Never served from the app's offline cache.

const without_id = <T extends { _id?: unknown }>(o: T): Omit<T, "_id"> => { const { _id: _drop, ...rest } = o; return rest; };

/** Waits when the socket's buffer is full, so a slow phone doesn't pile the file up in memory. */
const write = (out: Writable, chunk: string): Promise<void> =>
    out.write(chunk) ? Promise.resolve() : new Promise((resolve) => out.once("drain", () => resolve()));

const withoutItemNutrients = <M extends { items: { nutrients?: unknown }[] }>(m: M): M => ({ ...m, items: m.items.map(({ nutrients: _drop, ...i }) => i) });

type Section = { key: string; model: Model<any>; sort: Record<string, 1 | -1>; map: (doc: any) => unknown };

const SECTIONS: Section[] = [
    // Each meal keeps its nutrient totals; its items keep food and grams, which give theirs again,
    // so the file stays near its size before nutrients (a restore works them out anyway).
    { key: "meals", model: MealModel, sort: { day: 1, eatenAt: 1, _id: 1 }, map: (d) => withoutItemNutrients(without_id(mealDto(d))) },
    { key: "usualMeals", model: UsualMealModel, sort: { createdAt: 1, _id: 1 }, map: (d) => without_id(usualMealDto(d)) },
    { key: "myFoods", model: MyFoodModel, sort: { key: 1 }, map: (d) => myFoodDto(d) },
    { key: "workouts", model: WorkoutModel, sort: { day: 1, at: 1, _id: 1 }, map: (d) => without_id(workoutDto(d)) },
    { key: "myExercises", model: MyExerciseModel, sort: { key: 1 }, map: (d) => myExerciseDto(d) },
    { key: "routines", model: RoutineModel, sort: { createdAt: 1, _id: 1 }, map: (d) => without_id(routineDto(d)) },
    { key: "weights", model: WeightModel, sort: { day: 1 }, map: (d) => ({ day: d.day, weightG: d.weightG, at: d.at.toISOString() }) },
    { key: "water", model: DayModel, sort: { day: 1 }, map: (d) => ({ day: d.day, glasses: d.waterGlasses }) },
    // The reports the user sent, in their own words, and what came of them (ruling Q8). For the
    // access copy only: a restore never reads them. No Ref, ticket or device details.
    {
        key: "reports", model: FeedbackModel, sort: { createdAt: 1, _id: 1 }, map: (d) => ({
            kind: d.kind, title: d.title, body: d.body, status: d.status, fixedIn: d.fixedIn, reply: d.reply,
            sentAt: d.createdAt.toISOString(), repliedAt: d.repliedAt ? d.repliedAt.toISOString() : null,
        }),
    },
];

/** Names the file for a restore (SNW-56), so another app's backup is told apart. Added in front
 *  of the 0.1.x fields; nothing was renamed or removed, so an older reader still reads it. */
export const EXPORT_APP = "snack-n-sweat";
export const EXPORT_VERSION = 1;

/** Writes the JSON file (contract `ExportFile`). Returns false when the user is gone. */
export const writeJsonExport = async (userId: Types.ObjectId, out: Writable): Promise<boolean> => {
    const user = await UserModel.findById(userId).lean();
    if (!user) return false;
    await write(out, `{"app":${JSON.stringify(EXPORT_APP)},"version":${EXPORT_VERSION},"exportedAt":${JSON.stringify(new Date().toISOString())},"user":${JSON.stringify(without_id(userDto(user)))},"targetStart":${JSON.stringify(user.targetStart ?? null)}`);
    for (const s of SECTIONS) {
        await write(out, `,${JSON.stringify(s.key)}:[`);
        let first = true;
        for await (const doc of s.model.find({ userId }).sort(s.sort).lean().cursor()) {
            await write(out, (first ? "" : ",") + JSON.stringify(s.map(doc)));
            first = false;
        }
        await write(out, "]");
    }
    await write(out, `,"consentLog":[`);
    let first = true;
    for await (const l of ConsentLogModel.find({ userId, action: { $in: ["given", "updated"] } }).sort({ at: 1, _id: 1 }).lean().cursor()) {
        await write(out, (first ? "" : ",") + JSON.stringify({ action: l.action, noticeVersion: l.noticeVersion, at: l.at.toISOString() }));
        first = false;
    }
    const header = NUTRIENTS.map(({ key, name, unit, tier }) => ({ key, name, unit, tier }));
    await write(out, `],"nutrients":${JSON.stringify(header)},"nutrientsNote":${JSON.stringify(NUTRIENTS_NOTE)}}`);
    return true;
};

export const NUTRIENTS_NOTE = "Each meal's nutrients are its total, in 1/1000 of each nutrient's unit (12300 is 12.3 g). A nutrient that isn't there wasn't tracked, which isn't 0. Items list no nutrients: each one's food and grams are enough to work them out again.";

const UNIT_SLUG = { g: "g", mg: "mg", "µg": "ug" } as const;
/** protein_g, vitamin_b12_ug: each nutrient's CSV column, in its shown unit. */
export const NUTRIENT_COLUMNS = NUTRIENTS.map((x) => `${x.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}_${UNIT_SLUG[x.unit]}`);

const NOT_TRACKED: Record<string, string> = { edited: "calories typed by hand", guess: "rough guess", noFigures: "no nutrient figures" };

/** An item's nutrient cells in the shown unit, blank when not known, then why none is known. */
const nutrientCells = (item: { nutrients?: { n?: Record<string, number | undefined>; untracked?: string } }): unknown[] => {
    const n = item.nutrients?.n;
    const why = !item.nutrients ? "saved before nutrients" : item.nutrients.untracked ? NOT_TRACKED[item.nutrients.untracked] : null;
    return [...NUTRIENTS.map((x) => { const v = n?.[x.key]; return typeof v === "number" ? v / 1000 : null; }), why];
};

/** The CSV's last line, one cell: written through csvCell, so its comma doesn't split it. */
export const CSV_FOOTER = "Food figures: USDA FoodData Central and Snack n Sweat recipe estimates; a blank nutrient cell means not tracked, not 0. Calories burned: 2024 Adult Compendium of Physical Activities. Exercise list: Snack n Sweat's own. All figures are estimates.";

/** One CSV cell: quoted when needed, and a leading = + - @ (a spreadsheet formula) defused with '. */
export const csvCell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const row = (cells: unknown[]): string => `${cells.map(csvCell).join(",")}\n`;

/** Meals (one row per item), workouts, exercise sets and weights, as four sections with a title line each. */
export const writeCsvExport = async (userId: Types.ObjectId, out: Writable): Promise<boolean> => {
    if (!(await UserModel.exists({ _id: userId }))) return false;
    await write(out, "Meals\n" + row(["day", "eaten_at", "slot", "text", "item", "qty", "unit", "grams", "kcal", "source", ...NUTRIENT_COLUMNS, "nutrients_not_tracked"]));
    for await (const m of MealModel.find({ userId }).sort({ day: 1, eatenAt: 1, _id: 1 }).lean().cursor()) {
        for (const i of m.items) await write(out, row([m.day, m.eatenAt.toISOString(), m.slot, m.text, i.name, i.qty, i.unit, i.grams, i.kcal, i.source, ...nutrientCells(i)]));
    }
    await write(out, "\nWorkouts\n" + row(["day", "at", "kind", "sport", "minutes", "effort", "note", "compendium_code", "met", "weight_kg_used", "kcal_burned_estimate", "exercises"]));
    for await (const w of WorkoutModel.find({ userId }).sort({ day: 1, at: 1, _id: 1 }).lean().cursor()) {
        await write(out, row([w.day, w.at.toISOString(), w.kind, w.sport, w.minutes, w.effort, w.note, w.activityCode, w.met10 === null ? null : w.met10 / 10, w.weightGUsed === null ? null : w.weightGUsed / 1000, w.kcalBurned, w.exercises?.length ?? 0]));
    }
    // One row per set; a blank cell isn't part of that exercise's measure.
    await write(out, "\nExercises\n" + row(["day", "at", "workout_kind", "exercise", "exercise_key", "measure", "set", "reps", "weight_kg", "seconds"]));
    for await (const w of WorkoutModel.find({ userId, "exercises.0": { $exists: true } }).sort({ day: 1, at: 1, _id: 1 }).lean().cursor()) {
        for (const e of w.exercises ?? []) {
            for (const [i, set] of e.sets.entries()) await write(out, row([w.day, w.at.toISOString(), w.kind, e.name, e.key, e.measure, i + 1, set.reps, set.weightG === undefined ? null : set.weightG / 1000, set.seconds]));
        }
    }
    await write(out, "\nWeights\n" + row(["day", "weight_kg"]));
    for await (const w of WeightModel.find({ userId }).sort({ day: 1 }).lean().cursor()) await write(out, row([w.day, w.weightG / 1000]));
    await write(out, "\n" + row([CSV_FOOTER]));
    return true;
};
