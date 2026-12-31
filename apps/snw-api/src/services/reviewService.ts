import type { Types } from "mongoose";
import type { WeekReview } from "@snack-n-sweat/types";
import UserModel from "../models/User";
import WeightModel from "../models/Weight";
import WorkoutModel from "../models/Workout";
import { AppError } from "../utils/AppError";
import { MESSAGES, notFound } from "../utils/messages";
import { addDays, dayKeyInZone } from "../utils/timezone";
import { nutrientDays } from "./nutrientDayService";
import { reportDays } from "./reportService";
import { average, firstDay, PREVIOUS_WEIGH_IN_DAYS, weekIsOver, weekState, weightChange } from "./weekMath";

// GET /review/week (SNW-66): one closed week, worked out from the entries on each read on the
// `{userId, day}` indexes. The per-day figures are the PDF's (reportDays), so the review, the
// PDF and Today always agree. Nothing is stored.

export const buildWeek = async (userId: Types.ObjectId, zone: string, start: string, now: Date = new Date()): Promise<WeekReview> => {
    if (!weekIsOver(start, dayKeyInZone(now, zone))) {
        throw new AppError(400, MESSAGES.weekNotOver, { code: "invalid_input", issues: [{ path: "start", message: MESSAGES.weekNotOver }] });
    }
    const end = addDays(start, 6);
    const [user, days, nutrients, previous, anyBefore, workouts] = await Promise.all([
        UserModel.findById(userId).select("goals createdAt").lean(),
        reportDays(userId, start, end),
        nutrientDays(userId, start, end),
        WeightModel.findOne({ userId, day: { $lt: start, $gte: addDays(start, -PREVIOUS_WEIGH_IN_DAYS) } }, { day: 1, weightG: 1 }).sort({ day: -1 }).lean(),
        WeightModel.exists({ userId, day: { $lt: start } }),
        WorkoutModel.find({ userId, day: { $gte: start, $lte: end } }, { day: 1, kind: 1, sport: 1, minutes: 1, effort: 1, kcalBurned: 1, "exercises.key": 1 }).sort({ day: 1, at: 1, _id: 1 }).lean(),
    ]);
    if (!user) throw AppError.notFound(notFound("account"));
    const state = weekState(days, dayKeyInZone(user.createdAt, zone));
    const from = firstDay(start, state, dayKeyInZone(user.createdAt, zone));
    const counted = days.filter((d) => d.day >= from);
    const estimated = workouts.filter((w) => typeof w.kcalBurned === "number");
    return {
        week: { start, end },
        from,
        state,
        goals: { kcalTarget: user.goals?.kcalTarget ?? null, workoutsPerWeek: user.goals?.workoutsPerWeek ?? null },
        food: average(counted),
        workouts: {
            count: workouts.length,
            minutes: workouts.reduce((s, w) => s + w.minutes, 0),
            burnedKcal: estimated.length ? estimated.reduce((s, w) => s + (w.kcalBurned ?? 0), 0) : null,
            estimated: estimated.length,
            items: workouts.map((w) => ({ day: w.day, kind: w.kind, sport: w.sport ?? null, minutes: w.minutes, effort: w.effort, kcalBurned: w.kcalBurned ?? null, exercises: w.exercises?.length ?? 0 })),
        },
        weight: weightChange(
            days.flatMap((d) => (d.weightG === null ? [] : [{ day: d.day, weightG: d.weightG }])),
            previous ? { day: previous.day, weightG: previous.weightG } : null,
            !!anyBefore,
            start,
        ),
        // SNW-67 design 10.1: the days the review counts; the app works out the averages.
        nutrients: { days: nutrients.days.filter((d) => d.day >= from), targets: nutrients.targets, targetKinds: nutrients.targetKinds },
    };
};
