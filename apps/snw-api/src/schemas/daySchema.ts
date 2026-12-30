import { z } from "./z";
import { dayKey } from "./mealSchema";

const dayParams = z.object({ day: dayKey });

export const putWeightSchemas = {
    params: dayParams,
    body: z.object({ weightG: z.number().int().min(20_000, "Weight is too small").max(400_000, "Weight is too big") }),
};
export const weightDaySchemas = { params: dayParams };
export const listWeightSchemas = { query: z.object({ range: z.enum(["1m", "3m", "1y", "all"]).default("all") }) };

export const putWaterSchemas = {
    params: dayParams,
    body: z.object({ glasses: z.number().int().min(0, "Glasses can't be negative").max(40, "Glasses is too big") }),
};

/** Every goal is optional (null = not set), but all four are sent, as PUT replaces them. */
export const putGoalsSchemas = {
    body: z.object({
        kcalTarget: z.number().int().min(1_000, "Daily calories is too small").max(5_000, "Daily calories is too big").multipleOf(50, "Daily calories goes in steps of 50").nullable(),
        workoutsPerWeek: z.number().int().min(0).max(14).nullable(),
        targetWeightG: z.number().int().min(20_000).max(400_000).nullable(),
        waterGlasses: z.number().int().min(0).max(20).nullable(),
    }),
};

export const daySchemas = { query: z.object({ date: dayKey.optional() }) };

/** A month from 2020-01; one after this month in the user's zone is refused in the service. */
export const monthSchemas = {
    query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "That month isn't valid").refine((m) => m >= "2020-01", "That month isn't valid") }),
};
