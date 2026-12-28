import { z } from "./z";

export const exportSchemas = { query: z.object({ format: z.enum(["json", "csv"]).default("json") }) };
