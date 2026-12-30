import type { PipelineStage, Types } from "mongoose";
import type { NutrientDaysReply, Nutrients } from "@snack-n-sweat/types";
import { NUTRIENT_KEYS } from "../data/nutrients";
import MealModel from "../models/Meal";

/**
 * The user's daily nutrient targets.
 * shortcut: none can be set until batch 3 adds PUT /nutrient-targets; read them from the user then.
 */
export const nutrientTargets = async (_userId: Types.ObjectId): Promise<Nutrients> => ({});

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
