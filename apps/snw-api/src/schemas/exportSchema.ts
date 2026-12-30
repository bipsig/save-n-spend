import { z } from "./z";
import { dayKey } from "./mealSchema";

export const exportSchemas = { query: z.object({ format: z.enum(["json", "csv"]).default("json") }) };

/** The PDF report's range: both days inclusive, at most 366 days (a leap year). */
const reportRange = <T extends { from: string; to: string }>(q: z.ZodType<T>) => q
    .refine((r) => r.from <= r.to, { message: "The start date is after the end date", path: ["from"] })
    .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 < 366, { message: "Pick at most 366 days", path: ["to"] });

export const reportSchemas = { query: reportRange(z.object({ from: dayKey, to: dayKey, meals: z.enum(["0", "1"]).default("0"), exercises: z.enum(["0", "1"]).default("0") })) };
export const reportSizeSchemas = { query: reportRange(z.object({ from: dayKey, to: dayKey })) };
