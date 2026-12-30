import type { Writable } from "stream";
import type { Types } from "mongoose";
import type { Model } from "mongoose";
import ConsentLogModel from "../models/ConsentLog";
import DayModel from "../models/Day";
import FeedbackModel from "../models/Feedback";
import MealModel from "../models/Meal";
import MyFoodModel from "../models/MyFood";
import UserModel from "../models/User";
import UsualMealModel from "../models/UsualMeal";
import WeightModel from "../models/Weight";
import WorkoutModel from "../models/Workout";
import { userDto } from "../utils/dto";
import { mealDto, myFoodDto, usualMealDto } from "./mealService";
import { workoutDto } from "./workoutService";

// GET /export (design 4.2): every document of the user, minus internal ids and the password
// hash, written out per collection with a cursor as it is read, so a big account is never held
// in memory at once (design 6.2, bounded work). Never served from the app's offline cache.

const without_id = <T extends { _id?: unknown }>(o: T): Omit<T, "_id"> => { const { _id: _drop, ...rest } = o; return rest; };

/** Waits when the socket's buffer is full, so a slow phone doesn't pile the file up in memory. */
const write = (out: Writable, chunk: string): Promise<void> =>
    out.write(chunk) ? Promise.resolve() : new Promise((resolve) => out.once("drain", () => resolve()));

type Section = { key: string; model: Model<any>; sort: Record<string, 1 | -1>; map: (doc: any) => unknown };

const SECTIONS: Section[] = [
    { key: "meals", model: MealModel, sort: { day: 1, eatenAt: 1, _id: 1 }, map: (d) => without_id(mealDto(d)) },
    { key: "usualMeals", model: UsualMealModel, sort: { createdAt: 1, _id: 1 }, map: (d) => without_id(usualMealDto(d)) },
    { key: "myFoods", model: MyFoodModel, sort: { key: 1 }, map: (d) => myFoodDto(d) },
    { key: "workouts", model: WorkoutModel, sort: { day: 1, at: 1, _id: 1 }, map: (d) => without_id(workoutDto(d)) },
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
    await write(out, `{"app":${JSON.stringify(EXPORT_APP)},"version":${EXPORT_VERSION},"exportedAt":${JSON.stringify(new Date().toISOString())},"user":${JSON.stringify(without_id(userDto(user)))}`);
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
    await write(out, "]}");
    return true;
};

/** One CSV cell: quoted when needed, and a leading = + - @ (a spreadsheet formula) defused with '. */
export const csvCell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const row = (cells: unknown[]): string => `${cells.map(csvCell).join(",")}\n`;

/** Meals (one row per item), workouts and weights, as three sections with a title line each. */
export const writeCsvExport = async (userId: Types.ObjectId, out: Writable): Promise<boolean> => {
    if (!(await UserModel.exists({ _id: userId }))) return false;
    await write(out, "Meals\n" + row(["day", "eaten_at", "slot", "text", "item", "qty", "unit", "grams", "kcal", "source"]));
    for await (const m of MealModel.find({ userId }).sort({ day: 1, eatenAt: 1, _id: 1 }).lean().cursor()) {
        for (const i of m.items) await write(out, row([m.day, m.eatenAt.toISOString(), m.slot, m.text, i.name, i.qty, i.unit, i.grams, i.kcal, i.source]));
    }
    await write(out, "\nWorkouts\n" + row(["day", "at", "kind", "sport", "minutes", "effort", "note", "compendium_code", "met", "weight_kg_used", "kcal_burned_estimate"]));
    for await (const w of WorkoutModel.find({ userId }).sort({ day: 1, at: 1, _id: 1 }).lean().cursor()) {
        await write(out, row([w.day, w.at.toISOString(), w.kind, w.sport, w.minutes, w.effort, w.note, w.activityCode, w.met10 === null ? null : w.met10 / 10, w.weightGUsed === null ? null : w.weightGUsed / 1000, w.kcalBurned]));
    }
    await write(out, "\nWeights\n" + row(["day", "weight_kg"]));
    for await (const w of WeightModel.find({ userId }).sort({ day: 1 }).lean().cursor()) await write(out, row([w.day, w.weightG / 1000]));
    await write(out, "\nFood figures: USDA FoodData Central and Snack n Sweat recipe estimates. Calories burned: 2024 Adult Compendium of Physical Activities. All figures are estimates.\n");
    return true;
};
