import type { Types } from "mongoose";
import type { NutrientMiss, Nutrients, TargetKinds } from "@snack-n-sweat/types";
import DayModel from "../models/Day";
import MealModel from "../models/Meal";
import UserModel from "../models/User";
import WeightModel from "../models/Weight";
import WorkoutModel from "../models/Workout";
import { addDays, daysBetween } from "../utils/timezone";
import { streakFrom } from "./dayService";
import { exerciseReport, type ReportExercise } from "./exerciseReads";
import { nutrientDays } from "./nutrientDayService";

// GET /export/report (SNW-60, ruling Q18): the figures the PDF prints, in one bounded read per
// collection over the range on the `{userId, day}` indexes. Each day's figures are worked out as
// GET /day works out that day's, so the two always agree. Its nutrients are GET /nutrients/days's
// own aggregation (SNW-67 design 10.3), so the PDF and the app's screens print the same figures.
// Nothing is stored or cached.

export type ReportDay = { day: string; eatenKcal: number; burnedKcal: number | null; workouts: number; waterGlasses: number | null; weightG: number | null };
/** The PDF's day: null nutrients with no meal that day. */
export type ReportDayOut = ReportDay & { nutrients: { n: Nutrients; miss: NutrientMiss } | null };
export type ReportMeal = { day: string; eatenAt: string; slot: string; text: string | null; kcal: number; items: { name: string; qty: number; unit: string; kcal: number }[] };
export type HealthReport = {
    range: { from: string; to: string };
    goals: { kcalTarget: number | null; workoutsPerWeek: number | null; targetWeightG: number | null; waterGlasses: number | null };
    streakDays: number;
    days: ReportDayOut[];
    nutrientTargets: Nutrients;
    /** SNW-113: a kind for every key in `nutrientTargets`. */
    nutrientTargetKinds: TargetKinds;
    meals?: ReportMeal[];
    /** Only with `exercises=1` (SNW-120 16.3): GET /exercises/stats's rows over the range. */
    exercises?: ReportExercise[];
};

/** Longest range one report covers. */
export const REPORT_MAX_DAYS = 366;
/** How far back the streak looks, as GET /day. */
const STREAK_WINDOW_DAYS = 730;

/** One day's figures, with the two counts the weekly review needs besides the PDF's. */
export type ReportDayFull = ReportDay & { meals: number; workoutMinutes: number };

/** Every day from `from` to `to`, each worked out as GET /day works out that day. */
export const reportDays = async (userId: Types.ObjectId, from: string, to: string): Promise<ReportDayFull[]> => {
    const range = { userId, day: { $gte: from, $lte: to } };
    const [mealDays, workouts, water, weights] = await Promise.all([
        MealModel.aggregate<{ _id: string; kcal: number; n: number }>([{ $match: range }, { $group: { _id: "$day", kcal: { $sum: "$kcal" }, n: { $sum: 1 } } }]),
        WorkoutModel.aggregate<{ _id: string; n: number; minutes: number; burned: number; estimated: number }>([
            { $match: range },
            // A number sorts above null in BSON order, so `$gt: null` counts the ones with an estimate.
            { $group: { _id: "$day", n: { $sum: 1 }, minutes: { $sum: "$minutes" }, burned: { $sum: { $ifNull: ["$kcalBurned", 0] } }, estimated: { $sum: { $cond: [{ $gt: ["$kcalBurned", null] }, 1, 0] } } } },
        ]),
        DayModel.find(range, { day: 1, waterGlasses: 1 }).lean(),
        WeightModel.find(range, { day: 1, weightG: 1 }).lean(),
    ]);
    const eaten = new Map(mealDays.map((d) => [d._id, d]));
    const worked = new Map(workouts.map((d) => [d._id, d]));
    const glasses = new Map(water.map((d) => [d.day, d.waterGlasses]));
    const weighed = new Map(weights.map((d) => [d.day, d.weightG]));
    const days: ReportDayFull[] = [];
    for (let i = 0, n = daysBetween(from, to); i <= n; i++) {
        const day = addDays(from, i);
        const w = worked.get(day);
        const m = eaten.get(day);
        days.push({
            day,
            eatenKcal: m?.kcal ?? 0,
            burnedKcal: w && w.estimated > 0 ? w.burned : null,
            workouts: w?.n ?? 0,
            waterGlasses: glasses.get(day) ?? null,
            weightG: weighed.get(day) ?? null,
            meals: m?.n ?? 0,
            workoutMinutes: w?.minutes ?? 0,
        });
    }
    return days;
};

export const buildReport = async (userId: Types.ObjectId, from: string, to: string, withMeals: boolean, withExercises = false): Promise<HealthReport> => {
    const range = { userId, day: { $gte: from, $lte: to } };
    const [user, full, nutrients, meals, streakDays, exercises] = await Promise.all([
        UserModel.findById(userId).select("goals").lean(),
        reportDays(userId, from, to),
        nutrientDays(userId, from, to),
        withMeals ? MealModel.find(range).sort({ day: 1, eatenAt: 1, _id: 1 }).lean() : Promise.resolve(null),
        MealModel.distinct("day", { userId, day: { $lte: to, $gte: addDays(to, -STREAK_WINDOW_DAYS) } }),
        withExercises ? exerciseReport(userId, from, to) : Promise.resolve(null),
    ]);
    // The PDF's reply keeps exactly its own fields.
    const byDay = new Map(nutrients.days.map((d) => [d.day, { n: d.n, miss: d.miss }]));
    const days: ReportDayOut[] = full.map(({ meals: _meals, workoutMinutes: _minutes, ...d }) => ({ ...d, nutrients: byDay.get(d.day) ?? null }));
    const g = user?.goals;
    return {
        range: { from, to },
        goals: { kcalTarget: g?.kcalTarget ?? null, workoutsPerWeek: g?.workoutsPerWeek ?? null, targetWeightG: g?.targetWeightG ?? null, waterGlasses: g?.waterGlasses ?? null },
        streakDays: streakFrom(to, (streakDays as string[]).sort().reverse()),
        days,
        nutrientTargets: nutrients.targets,
        nutrientTargetKinds: nutrients.targetKinds ?? {},
        ...(meals ? {
            meals: meals.map((m) => ({
                day: m.day, eatenAt: m.eatenAt.toISOString(), slot: m.slot, text: m.text ?? null, kcal: m.kcal,
                items: m.items.map((i) => ({ name: i.name, qty: i.qty, unit: i.unit, kcal: i.kcal })),
            })),
        } : {}),
        ...(exercises ? { exercises } : {}),
    };
};

/** What the "Every meal" pages will hold, without the meals themselves: each day that has a
 *  meal, newest first as the PDF prints them, with the characters of each meal's item line; and
 *  the Exercises table's rows (SNW-120), 0 when the range has none and the switch is hidden. */
export type ReportSize = { days: { day: string; itemChars: number[] }[]; exercises: number };

// The PDF prints each item as "name (qty unit, kcal kcal)", joined by ", ": 13 characters
// besides the name, the quantity, the unit and the kcal.
const ITEM_FRAME_CHARS = 13;

/** GET /export/report/size: for the meals, one aggregation on the `{userId, day}` index, and only
 *  numbers leave the database. The exercise rows are counted by building them, so the count is
 *  the table's. shortcut: that reads the range's workouts with exercises (about 190 KB for a
 *  heavy year); a counting aggregation if Diagnostics shows it slow. */
export const reportSize = async (userId: Types.ObjectId, from: string, to: string): Promise<ReportSize> => {
    const len = (v: string) => ({ $strLenCP: { $toString: v } });
    const [days, exercises] = await Promise.all([MealModel.aggregate<{ _id: string; itemChars: number[] }>([
        { $match: { userId, day: { $gte: from, $lte: to } } },
        { $sort: { day: 1, eatenAt: 1, _id: 1 } },
        { $project: { day: 1, chars: { $sum: { $map: { input: "$items", in: { $add: [len("$$this.name"), len("$$this.qty"), len("$$this.unit"), len("$$this.kcal"), ITEM_FRAME_CHARS] } } } } } },
        { $group: { _id: "$day", itemChars: { $push: "$chars" } } },
        { $sort: { _id: -1 } },
    ]), exerciseReport(userId, from, to)]);
    return { days: days.map((d) => ({ day: d._id, itemChars: d.itemChars })), exercises: exercises.length };
};
