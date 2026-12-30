import { z } from "./z";
import { putGoalsSchemas, putWaterSchemas, putWeightSchemas } from "./daySchema";
import { createMealSchemas, dayKey, mealItems, myFoodKey, putMyFoodSchemas } from "./mealSchema";
import { createWorkoutSchemas } from "./workoutSchema";
import { nutrientTargetsBody } from "./nutrientFields";

// POST /restore (SNW-56): a JSON export as the body. The file itself is checked loosely here, as
// a record, so a Save n Spend backup or a file from 0.1.x reaches the service and gets its own
// message; each entry is then checked by the service against the same rules as the route that
// saves it, picked field by field from the file (its `day`, `kcal`, ids and stamps are ignored and
// worked out again).

export const restoreSchemas = { body: z.record(z.string(), z.unknown()) };

/** The sections a restore reads. Reports, the consent log and the account fields never are. */
export const RESTORED = ["meals", "workouts", "weights", "water", "usualMeals", "myFoods"] as const;

/** Bounded work per file (design 6.2): about 8 heavy years. */
export const MAX_RESTORE_ENTRIES = 20_000;

export const ENTRY_SCHEMAS = {
    meals: createMealSchemas.body.omit({ usualMealId: true }).strict(),
    workouts: createWorkoutSchemas.body.strict(),
    weights: z.object({ day: dayKey, weightG: putWeightSchemas.body.shape.weightG }).strict(),
    water: z.object({ day: dayKey, glasses: putWaterSchemas.body.shape.glasses }).strict(),
    usualMeals: z.object({
        name: z.string().trim().min(1, "Name is required").max(60),
        items: mealItems,
        uses: z.number().int().min(0).max(1_000_000).optional(),
        lastUsedAt: z.iso.datetime({ offset: true }).nullable().optional(),
    }).strict(),
    myFoods: putMyFoodSchemas.body.extend({ key: myFoodKey }).strict(),
    goals: putGoalsSchemas.body.strict(),
    nutrientTargets: nutrientTargetsBody,
} as const;

/** The fields each section's entry is read from; anything else in the file is left behind. */
export const ENTRY_FIELDS: Record<keyof typeof ENTRY_SCHEMAS, string[]> = {
    meals: ["clientId", "eatenAt", "slot", "text", "parser", "items"],
    workouts: ["clientId", "at", "kind", "sport", "minutes", "effort", "note"],
    weights: ["day", "weightG"],
    water: ["day", "glasses"],
    usualMeals: ["name", "items", "uses", "lastUsedAt"],
    myFoods: ["key", "label", "unit", "grams", "kcalPerUnit", "nutrientsPerUnit"],
    goals: ["kcalTarget", "workoutsPerWeek", "targetWeightG", "waterGlasses"],
    nutrientTargets: [],
};

/** Only the listed fields that are there; items keep only the fields a meal item has. */
export const pick = (section: keyof typeof ENTRY_SCHEMAS, entry: unknown): unknown => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    // A map of nutrient keys, checked strictly as it is: an unknown key refuses the file.
    if (section === "nutrientTargets") return entry;
    const o = entry as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of ENTRY_FIELDS[section]) {
        if (o[k] === undefined) continue;
        out[k] = k === "items" && Array.isArray(o[k])
            ? (o[k] as unknown[]).map((i) => (i && typeof i === "object" ? pickItem(i as Record<string, unknown>) : i))
            : o[k];
    }
    return out;
};

const ITEM_FIELDS = ["name", "foodId", "source", "qty", "unit", "grams", "kcal"];
const pickItem = (i: Record<string, unknown>) => Object.fromEntries(ITEM_FIELDS.filter((k) => i[k] !== undefined).map((k) => [k, i[k]]));
