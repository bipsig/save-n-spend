import { z } from "./z";
import { dayKey } from "./mealSchema";

export const exportSchemas = { query: z.object({ format: z.enum(["json", "csv"]).default("json") }) };

/** The PDF report's range: both days inclusive, at most 366 days (a leap year). */
export const reportSchemas = {
    query: z.object({ from: dayKey, to: dayKey, meals: z.enum(["0", "1"]).default("0") })
        .refine((q) => q.from <= q.to, { message: "The start date is after the end date", path: ["from"] })
        .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < 366, { message: "Pick at most 366 days", path: ["to"] }),
};
