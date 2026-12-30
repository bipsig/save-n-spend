import { z } from "./z";
import { dayKey } from "./mealSchema";
import { nutrientTargetsBody } from "./nutrientFields";

/** The longest range GET /nutrients/days reads: a year, for Progress and the PDF. */
export const NUTRIENT_DAYS_MAX = 366;

export const nutrientDaysSchemas = {
    query: z.object({ from: dayKey, to: dayKey })
        .refine((q) => q.from <= q.to, { message: "The start date is after the end date", path: ["from"] })
        .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < NUTRIENT_DAYS_MAX, { message: `Pick at most ${NUTRIENT_DAYS_MAX} days`, path: ["to"] }),
};

export const putNutrientTargetsSchemas = { body: nutrientTargetsBody };
