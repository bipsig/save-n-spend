import type { Types } from "mongoose";
import type { MonthReply } from "@snack-n-sweat/types";
import MealModel from "../models/Meal";
import UserModel from "../models/User";
import { AppError } from "../utils/AppError";
import { MESSAGES, notFound } from "../utils/messages";
import { dayKeyInZone } from "../utils/timezone";
import { withinTarget } from "./dayFacts";

/** GET /day/month (SNW-69): which days of a month had a meal, and which of those were within the
 *  daily target by the day rule. One aggregation on `{userId, day}`; no kcal leaves the server. */
export const getMonth = async (userId: Types.ObjectId, zone: string, month: string): Promise<MonthReply> => {
    const today = dayKeyInZone(new Date(), zone);
    if (month > today.slice(0, 7)) throw new AppError(400, MESSAGES.futureMonth, { code: "invalid_input", issues: [{ path: "month", message: MESSAGES.futureMonth }] });
    const user = await UserModel.findById(userId).select("goals.kcalTarget createdAt").lean();
    if (!user) throw AppError.notFound(notFound("account"));
    const since = dayKeyInZone(user.createdAt, zone);
    const kcalTarget = user.goals?.kcalTarget ?? null;
    // Day keys sort as strings, so "-31" closes every month. Days before the account began don't
    // count, as the weekly review reads from the join day.
    const from = `${month}-01` > since ? `${month}-01` : since;
    const rows = await MealModel.aggregate<{ _id: string; meals: number; kcal: number }>([
        { $match: { userId, day: { $gte: from, $lte: `${month}-31` } } },
        { $group: { _id: "$day", meals: { $sum: 1 }, kcal: { $sum: "$kcal" } } },
        { $sort: { _id: 1 } },
    ]);
    return {
        month,
        today,
        since,
        kcalTarget,
        days: rows.map((r) => ({ day: r._id, meals: r.meals, withinTarget: withinTarget({ day: r._id, today, meals: r.meals, eatenKcal: r.kcal, kcalTarget }) })),
    };
};
