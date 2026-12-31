import type { Types } from "mongoose";
import type { DayReply, Goals, WeightEntry, WeightRange, WeightsReply } from "@snack-n-sweat/types";
import DayModel from "../models/Day";
import MealModel from "../models/Meal";
import UserModel from "../models/User";
import WeightModel from "../models/Weight";
import WorkoutModel from "../models/Workout";
import { AppError } from "../utils/AppError";
import { targetsDto } from "../utils/dto";
import { MESSAGES, notFound } from "../utils/messages";
import { addDays, dayKeyInZone, isoWeekday } from "../utils/timezone";
import { mealDto } from "./mealService";
import { dayNutrients } from "./nutrients";
import { milestonesFrom } from "./weightMilestones";

/** Today in the zone; a day after it is refused (one day of slack for a phone across a date line). */
export const refuseFuture = (day: string, zone: string): void => {
    if (day > addDays(dayKeyInZone(new Date(), zone), 1)) throw new AppError(400, MESSAGES.futureDay, { code: "invalid_input", issues: [{ path: "day", message: MESSAGES.futureDay }] });
};

export const putWeight = async (userId: Types.ObjectId, zone: string, day: string, weightG: number): Promise<WeightEntry> => {
    refuseFuture(day, zone);
    const w = await WeightModel.findOneAndUpdate({ userId, day }, { $set: { weightG, at: new Date() } }, { new: true, upsert: true }).lean();
    // The first weigh-in after a target set with no weight: the way starts here (SNW-72).
    await fillTargetStart(userId);
    return { day: w!.day, weightG: w!.weightG, at: w!.at.toISOString() };
};

/** A target with no start: the first weight ever, the only start that can be known for a target
 *  set before milestones, and the one weigh-in there is for a target set with none (SNW-72, S19). */
export const fillTargetStart = async (userId: Types.ObjectId): Promise<{ day: string; weightG: number } | null> => {
    const first = await WeightModel.findOne({ userId }, { day: 1, weightG: 1 }).sort({ day: 1 }).lean();
    if (!first) return null;
    const start = { day: first.day, weightG: first.weightG };
    // Only while the start is still empty, so two writes at once can't replace one already set.
    const u = await UserModel.findOneAndUpdate({ _id: userId, "goals.targetWeightG": { $ne: null }, targetStart: null }, { $set: { targetStart: start } }, { new: true }).select("targetStart").lean();
    return u?.targetStart ?? null;
};

export const deleteWeight = async (userId: Types.ObjectId, day: string): Promise<void> => {
    const r = await WeightModel.deleteOne({ userId, day });
    if (!r.deletedCount) throw AppError.notFound(notFound("weight entry"));
};

const RANGE_DAYS: Record<Exclude<WeightRange, "all">, number> = { "1m": 30, "3m": 91, "1y": 365 };

export const listWeights = async (userId: Types.ObjectId, zone: string, range: WeightRange): Promise<WeightsReply> => {
    const today = dayKeyInZone(new Date(), zone);
    const filter = range === "all" ? { userId } : { userId, day: { $gte: addDays(today, -RANGE_DAYS[range]) } };
    const [rows, user] = await Promise.all([
        WeightModel.find(filter, { day: 1, weightG: 1 }).sort({ day: 1 }).lean(),
        UserModel.findById(userId).select("goals.targetWeightG targetStart").lean(),
    ]);
    const items = rows.map((r) => ({ day: r.day, weightG: r.weightG }));
    const targetG = user?.goals?.targetWeightG ?? null;
    const start = targetG === null ? null : user?.targetStart ?? await fillTargetStart(userId);
    // Milestones count every weight since the start, whatever the range on screen.
    const since = !start ? [] : range === "all"
        ? items
        : (await WeightModel.find({ userId, day: { $gte: start.day } }, { day: 1, weightG: 1 }).sort({ day: 1 }).lean()).map((r) => ({ day: r.day, weightG: r.weightG }));
    return { items, targetG, milestones: milestonesFrom(since, start, targetG) };
};

export const putWater = async (userId: Types.ObjectId, zone: string, day: string, glasses: number): Promise<{ day: string; glasses: number }> => {
    refuseFuture(day, zone);
    const d = await DayModel.findOneAndUpdate({ userId, day }, { $set: { waterGlasses: glasses } }, { new: true, upsert: true }).lean();
    return { day: d!.day, glasses: d!.waterGlasses };
};

export const putGoals = async (userId: Types.ObjectId, zone: string, goals: Goals): Promise<Goals> => {
    const before = await UserModel.findById(userId).select("goals.targetWeightG").lean();
    if (!before) throw AppError.notFound(notFound("account"));
    // A new target starts a new way, from the latest weight on or before today (SNW-72, S19);
    // with none yet, the next weigh-in starts it. The same target sent again keeps its start.
    const set: Record<string, unknown> = { goals };
    if (goals.targetWeightG === null) set.targetStart = null;
    else if (goals.targetWeightG !== (before.goals?.targetWeightG ?? null)) {
        const latest = await WeightModel.findOne({ userId, day: { $lte: dayKeyInZone(new Date(), zone) } }, { day: 1, weightG: 1 }).sort({ day: -1 }).lean();
        set.targetStart = latest ? { day: latest.day, weightG: latest.weightG } : null;
    }
    const u = await UserModel.findByIdAndUpdate(userId, { $set: set }, { new: true }).select("goals").lean();
    if (!u) throw AppError.notFound(notFound("account"));
    return { kcalTarget: u.goals.kcalTarget ?? null, workoutsPerWeek: u.goals.workoutsPerWeek ?? null, targetWeightG: u.goals.targetWeightG ?? null, waterGlasses: u.goals.waterGlasses ?? null };
};

/** Days in a row with any meal, ending `date`, or the day before when `date` has none yet. Pure, for tests. */
export const streakFrom = (date: string, mealDaysDesc: string[]): number => {
    const days = new Set(mealDaysDesc);
    let cursor = days.has(date) ? date : addDays(date, -1);
    let n = 0;
    while (days.has(cursor)) { n += 1; cursor = addDays(cursor, -1); }
    return n;
};

/** How far back the streak looks. */
const STREAK_WINDOW_DAYS = 730;

/** Today (design 2.3, 4.2): one read per collection, nothing stored. */
export const getDay = async (userId: Types.ObjectId, zone: string, date?: string): Promise<DayReply> => {
    const day = date ?? dayKeyInZone(new Date(), zone);
    const monday = addDays(day, 1 - isoWeekday(day));
    const sunday = addDays(monday, 6);
    const [user, meals, workoutsToday, weekCount, latest, water, mealDays] = await Promise.all([
        UserModel.findById(userId).select("goals nutrientTargets nutrientTargetKinds").lean(),
        MealModel.find({ userId, day }).sort({ eatenAt: 1, _id: 1 }).lean(),
        WorkoutModel.find({ userId, day }, { kcalBurned: 1 }).lean(),
        WorkoutModel.countDocuments({ userId, day: { $gte: monday, $lte: sunday } }),
        WeightModel.findOne({ userId, day: { $lte: day } }).sort({ day: -1 }).lean(),
        DayModel.findOne({ userId, day }).lean(),
        MealModel.distinct("day", { userId, day: { $lte: day, $gte: addDays(day, -STREAK_WINDOW_DAYS) } }),
    ]);
    const earlier = latest ? await WeightModel.findOne({ userId, day: { $lte: addDays(day, -30) } }).sort({ day: -1 }).lean() : null;
    const estimated = workoutsToday.filter((w) => typeof w.kcalBurned === "number");
    const targets = targetsDto(user);
    return {
        date: day,
        kcal: { eaten: meals.reduce((s, m) => s + m.kcal, 0), target: user?.goals?.kcalTarget ?? null },
        burned: { kcal: estimated.reduce((s, w) => s + (w.kcalBurned ?? 0), 0), workouts: estimated.length },
        meals: meals.map(mealDto),
        workouts: { today: workoutsToday.length, week: weekCount, goal: user?.goals?.workoutsPerWeek ?? null },
        weight: { latestG: latest?.weightG ?? null, day: latest?.day ?? null, change30dG: latest && earlier ? latest.weightG - earlier.weightG : null },
        water: { glasses: water?.waterGlasses ?? 0, goal: user?.goals?.waterGlasses ?? null },
        streakDays: streakFrom(day, (mealDays as string[]).sort().reverse()),
        nutrients: { ...dayNutrients(meals), targets: targets.nutrientTargets, targetKinds: targets.nutrientTargetKinds },
    };
};
