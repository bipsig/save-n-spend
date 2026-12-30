import { z } from "./z";
import { dayKey } from "./mealSchema";
import { MESSAGES } from "../utils/messages";
import { isoWeekday } from "../utils/timezone";

/** A fixed Monday, not an offset from today: a saved copy or a slow answer can't change week at midnight. */
export const weekReviewSchemas = { query: z.object({ start: dayKey.refine((d) => isoWeekday(d) === 1, MESSAGES.weekStartsMonday) }) };
