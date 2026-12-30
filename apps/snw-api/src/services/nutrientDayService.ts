import type { PipelineStage, Types } from "mongoose";
import type { NutrientDaysReply, NutrientKey, Nutrients, NutrientTopReply } from "@snack-n-sweat/types";
import { NUTRIENT_KEYS } from "../data/nutrients";
import MealModel from "../models/Meal";
import UserModel from "../models/User";
import { AppError } from "../utils/AppError";
import { nutrientMap } from "../utils/dto";
import { AUTH_MESSAGES } from "../middleware/authMiddleware";

/** The user's daily nutrient targets; none set is `{}`. */
export const nutrientTargets = async (userId: Types.ObjectId): Promise<Nutrients> =>
    nutrientMap((await UserModel.findById(userId).select("nutrientTargets").lean())?.nutrientTargets);

/** PUT /nutrient-targets: replaces the set with the keys sent. `goals` is never touched, nor this by PUT /goals. */
export const putNutrientTargets = async (userId: Types.ObjectId, targets: Nutrients): Promise<Nutrients> => {
    const set = nutrientMap(targets);
    const u = await UserModel.findByIdAndUpdate(userId, Object.keys(set).length ? { $set: { nutrientTargets: set } } : { $unset: { nutrientTargets: 1 } }, { new: true })
        .select("nutrientTargets").lean();
    if (!u) throw AppError.unauthenticated(AUTH_MESSAGES.signIn);
    return nutrientMap(u.nutrientTargets);
};

const has = (k: string) => ({ $ne: [{ $type: `$nutrients.n.${k}` }, "missing"] });

/**
 * GET /nutrients/days: per day, the same figures as `dayNutrients` over that day's meals, in one
 * aggregation on `{userId, day}` so a year of meals is never held in memory.
 */
export const nutrientDays = async (userId: Types.ObjectId, from: string, to: string): Promise<NutrientDaysReply> => {
    const group: { _id: string } & Record<string, unknown> = {
        _id: "$day",
        meals: { $sum: 1 },
        tracked: { $sum: { $cond: [{ $gt: [{ $size: { $objectToArray: { $ifNull: ["$nutrients.n", {}] } } }, 0] }, 1, 0] } },
    };
    for (const k of NUTRIENT_KEYS) {
        group[`s_${k}`] = { $sum: { $ifNull: [`$nutrients.n.${k}`, 0] } };
        group[`h_${k}`] = { $sum: { $cond: [has(k), 1, 0] } };
        group[`f_${k}`] = { $sum: { $cond: [{ $and: [has(k), { $not: [{ $gt: [{ $ifNull: [`$nutrients.miss.${k}`, 0] }, 0] }] }] }, 1, 0] } };
    }
    const [rows, targets] = await Promise.all([
        MealModel.aggregate<Record<string, number> & { _id: string }>([
            { $match: { userId, day: { $gte: from, $lte: to } } },
            // As savedNutrients: a meal whose items carry no nutrients counts as saved before them.
            { $set: { nutrients: { $cond: [{ $anyElementTrue: [{ $map: { input: "$items", in: { $ne: [{ $ifNull: ["$$this.nutrients", null] }, null] } } }] }, "$nutrients", "$$REMOVE"] } } },
            { $group: group as PipelineStage.Group["$group"] },
            { $sort: { _id: 1 } },
        ]),
        nutrientTargets(userId),
    ]);
    return {
        days: rows.map((r) => {
            const n: Nutrients = {};
            const miss: Nutrients = {};
            for (const k of NUTRIENT_KEYS) {
                if (r[`h_${k}`] > 0) n[k] = r[`s_${k}`];
                if (r[`f_${k}`] < r.meals) miss[k] = r.meals - r[`f_${k}`];
            }
            return { day: r._id, n, miss, meals: r.meals, untrackedMeals: r.meals - r.tracked };
        }),
        targets,
    };
};

/** How many items "Most from" lists. */
export const TOP_ITEMS = 3;

/**
 * GET /nutrients/top: the items that gave the most of one nutrient over the range, from each
 * item's stored figure (pinned when its meal was saved). Items named alike, case aside, are one
 * row, named as most recently eaten. An item with no figure for it adds nothing.
 */
export const nutrientTop = async (userId: Types.ObjectId, key: NutrientKey, from: string, to: string): Promise<NutrientTopReply> => {
    const rows = await MealModel.aggregate<{ name: string; amount: number; times: number }>([
        { $match: { userId, day: { $gte: from, $lte: to } } },
        { $sort: { eatenAt: -1, _id: -1 } },
        { $unwind: "$items" },
        { $match: { [`items.nutrients.n.${key}`]: { $type: "number" } } },
        { $group: { _id: { $toLower: "$items.name" }, name: { $first: "$items.name" }, amount: { $sum: `$items.nutrients.n.${key}` }, times: { $sum: 1 } } },
        // An item that gave none of it (a known 0, as egg for fibre) isn't one it came from.
        { $match: { amount: { $gt: 0 } } },
        { $sort: { amount: -1, _id: 1 } },
        { $limit: TOP_ITEMS },
        { $project: { _id: 0, name: 1, amount: 1, times: 1 } },
    ]);
    return { items: rows };
};
