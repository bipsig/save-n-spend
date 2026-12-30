import type { NutrientKey } from "@snack-n-sweat/types";
import { z } from "./z";
import { dayKey } from "./mealSchema";
import { nutrientTargetsBody } from "./nutrientFields";
import { NUTRIENT_KEYS } from "../data/nutrients";

/** The longest range GET /nutrients/days reads: a year, for Progress and the PDF. */
export const NUTRIENT_DAYS_MAX = 366;

const dayRange = <T extends { from: string; to: string }>(q: z.ZodType<T>) => q
    .refine((v) => v.from <= v.to, { message: "The start date is after the end date", path: ["from"] })
    .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < NUTRIENT_DAYS_MAX, { message: `Pick at most ${NUTRIENT_DAYS_MAX} days`, path: ["to"] });

export const nutrientDaysSchemas = { query: dayRange(z.object({ from: dayKey, to: dayKey })) };

export const nutrientTopSchemas = {
    query: dayRange(z.object({ key: z.enum(NUTRIENT_KEYS as unknown as [NutrientKey, ...NutrientKey[]]), from: dayKey, to: dayKey })),
};

export const putNutrientTargetsSchemas = { body: nutrientTargetsBody };
