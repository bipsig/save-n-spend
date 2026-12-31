import type { Types } from "mongoose";
import type { HighlightsReply, WeightMilestones } from "@snack-n-sweat/types";
import { mealSignature } from "../data/mealSignature";
import DayModel from "../models/Day";
import MealModel from "../models/Meal";
import UsualMealModel from "../models/UsualMeal";
import UserModel from "../models/User";
import WeightModel from "../models/Weight";
import WorkoutModel from "../models/Workout";
import { AppError } from "../utils/AppError";
import { notFound } from "../utils/messages";
import { fillTargetStart } from "./dayService";
import { recentExerciseSessions } from "./exerciseReads";
import { highlightsFrom, type HighlightSnapshot } from "./highlightRules";
import { exerciseBests, windowsAt } from "./highlightSnapshotMath";
import { historySince } from "./monthService";
import { milestonesFrom } from "./weightMilestones";
import { nutrientDays } from "./nutrientDayService";
import { targetsDto } from "../utils/dto";

/** The nutrients a run can be about (SNW-113 Q9). */
const RUN_NUTRIENTS = ["prot", "fib"] as const;

// GET /highlights (SNW-68): one snapshot per request from indexed reads on `{userId, day}`, then
// the pure rules. Nothing is stored.

/** "Poha, chai", as the app's itemsLine. */
const itemsLine = (items: { name: string }[]): string => {
    const line = items.map((i) => i.name).join(", ");
    return line ? line[0].toUpperCase() + line.slice(1) : "";
};

const milestonesOf = async (userId: Types.ObjectId, targetG: number | null, stored: { day: string; weightG: number } | null): Promise<WeightMilestones | null> => {
    if (targetG === null) return null;
    const start = stored ?? await fillTargetStart(userId);
    if (!start) return null;
    const rows = await WeightModel.find({ userId, day: { $gte: start.day } }, { day: 1, weightG: 1 }).sort({ day: 1 }).lean();
    return milestonesFrom(rows.map((r) => ({ day: r.day, weightG: r.weightG })), start, targetG);
};

export const buildSnapshot = async (userId: Types.ObjectId, zone: string, now: Date = new Date()): Promise<HighlightSnapshot> => {
    const w = windowsAt(now, zone);
    const user = await UserModel.findById(userId).select("goals targetStart createdAt nutrientTargets nutrientTargetKinds").lean();
    if (!user) throw AppError.notFound(notFound("account"));
    const { nutrientTargets: targets, nutrientTargetKinds: kinds } = targetsDto(user);
    const runKeys = RUN_NUTRIENTS.filter((k) => targets[k] !== undefined);
    const [since, mealDays, recent, workoutDays, waterDays, milestones, usual, exercises, nutrients] = await Promise.all([
        historySince(userId, user.createdAt, zone),
        MealModel.aggregate<{ _id: string; meals: number; kcal: number }>([
            { $match: { userId, day: { $gte: w.mealsFrom, $lte: w.today } } },
            { $group: { _id: "$day", meals: { $sum: 1 }, kcal: { $sum: "$kcal" } } },
            { $sort: { _id: 1 } },
        ]),
        MealModel.find({ userId, day: { $gte: w.repeatFrom, $lte: w.today } }, { eatenAt: 1, "items.name": 1, "items.qty": 1, "items.unit": 1 }).lean(),
        WorkoutModel.aggregate<{ _id: string; count: number }>([
            { $match: { userId, day: { $gte: w.workoutsFrom, $lte: w.today } } },
            { $group: { _id: "$day", count: { $sum: 1 } } },
        ]),
        DayModel.find({ userId, day: { $gte: w.waterFrom, $lte: w.today } }, { day: 1, waterGlasses: 1 }).lean(),
        milestonesOf(userId, user.goals?.targetWeightG ?? null, user.targetStart ?? null),
        UsualMealModel.find({ userId }, { "items.name": 1, "items.qty": 1, "items.unit": 1 }).lean(),
        recentExerciseSessions(userId, w.exercisesFrom, w.today),
        runKeys.length ? nutrientDays(userId, w.nutrientsFrom, w.today) : null,
    ]);
    return {
        today: w.today,
        since,
        goals: { kcalTarget: user.goals?.kcalTarget ?? null, workoutsPerWeek: user.goals?.workoutsPerWeek ?? null, waterGlasses: user.goals?.waterGlasses ?? null },
        mealDays: mealDays.map((r) => ({ day: r._id, meals: r.meals, kcal: r.kcal })),
        workoutDays: workoutDays.map((r) => ({ day: r._id, count: r.count })),
        waterDays: waterDays.map((d) => ({ day: d.day, glasses: d.waterGlasses })),
        milestones,
        recentMeals: recent.map((m) => ({ id: String(m._id), signature: mealSignature(m.items), line: itemsLine(m.items), eatenAt: m.eatenAt.getTime() })),
        usual: { count: usual.length, signatures: usual.map((u) => mealSignature(u.items)) },
        exerciseBests: exerciseBests(exercises, w.exercisesFrom, w.today),
        nutrients: runKeys.map((key) => ({
            key,
            target: targets[key]!,
            kind: kinds[key]!,
            days: (nutrients?.days ?? []).map((d) => ({ day: d.day, meals: d.meals, amount: d.n[key], missing: !!d.miss[key] })),
        })),
    };
};

export const getHighlights = async (userId: Types.ObjectId, zone: string): Promise<HighlightsReply> => highlightsFrom(await buildSnapshot(userId, zone));
