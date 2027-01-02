import { z } from "./z";
import { CAPS } from "../constants";
import { isDayKey } from "../utils/timezone";
import { objectId } from "./fields";
import { ownNutrients } from "./nutrientFields";

export const clientId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "The entry's id isn't valid. Please update the app");
export const instant = z.iso.datetime({ offset: true }).transform((s) => new Date(s))
    .refine((d) => d.getTime() <= Date.now() + 86_400_000, "That's more than a day ahead");
export const dayKey = z.string().refine(isDayKey, "That date isn't valid");
export const idParams = z.object({ id: objectId });

export const mealItem = z.object({
    name: z.string().trim().min(1, "An item's name is required").max(80, "An item's name can be at most 80 characters"),
    foodId: z.string().regex(/^(fdc|recipe|mine):[A-Za-z0-9 _.-]{1,80}$/).nullable(),
    source: z.enum(["usda", "recipe", "guess", "mine"]),
    // In g or ml the quantity is the amount itself ("150 g"), so it may go up to the grams cap.
    qty: z.number().positive().max(5_000),
    unit: z.string().trim().min(1).max(20),
    grams: z.number().int().min(1).max(5_000),
    kcal: z.number().int().min(0).max(CAPS.itemKcal, "An item can be at most 5,000 kcal"),
}).strict().refine((i) => i.qty <= 100 || i.unit === "g" || i.unit === "ml", { path: ["qty"], message: "An item's quantity can be at most 100" });

export const mealItems = z.array(mealItem)
    .min(1, "Add at least one item")
    .max(CAPS.itemsPerMeal, `A meal can have up to ${CAPS.itemsPerMeal} items`)
    .refine((items) => items.reduce((s, i) => s + i.kcal, 0) <= CAPS.mealKcal, "A meal can be at most 10,000 kcal");

const slot = z.enum(["breakfast", "lunch", "dinner", "snack"]);
const parser = z.enum(["model", "rules", "picker", "usual"]);
const text = z.string().trim().max(CAPS.mealText, `What you ate can be at most ${CAPS.mealText} characters`).nullable();

const mealBody = z.object({
    clientId,
    eatenAt: instant,
    slot,
    text: text.optional(),
    parser,
    items: mealItems,
    usualMealId: objectId.optional(),
});

const mealPatchBody = z.object({
    eatenAt: instant.optional(),
    slot: slot.optional(),
    text: text.optional(),
    parser: parser.optional(),
    items: mealItems.optional(),
});

const page = { page: z.coerce.number().int().min(1).max(10_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(50) };

/** `from` and `to` inclusive, at most 92 days apart. Shared with workouts. */
export const rangeQuery = z.object({ from: dayKey, to: dayKey, ...page })
    .refine((q) => q.from <= q.to, { message: "The start date is after the end date", path: ["from"] })
    .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < CAPS.listDays, { message: `Pick at most ${CAPS.listDays} days`, path: ["to"] });

export const createMealSchemas = { body: mealBody };
export const patchMealSchemas = { params: idParams, body: mealPatchBody };
export const mealIdSchemas = { params: idParams };
export const listMealSchemas = { query: rangeQuery };

const usualFromItems = z.object({ name: z.string().trim().min(1, "Name is required").max(60), items: mealItems }).strict();
const usualFromMeal = z.object({ name: z.string().trim().min(1).max(60).optional(), fromMealId: objectId }).strict();
export const createUsualSchemas = { body: z.union([usualFromItems, usualFromMeal]) };

/** A dish key: lower case, as the app normalises it. */
export const myFoodKey = z.string().regex(/^[a-z0-9][a-z0-9 -]{0,79}$/);
export const myFoodKeySchemas = { params: z.object({ key: myFoodKey }) };
export const putMyFoodSchemas = {
    params: z.object({ key: myFoodKey }),
    body: z.object({
        label: z.string().trim().min(1, "Dish name is required").max(80),
        unit: z.string().trim().min(1).max(20),
        grams: z.number().int().min(1).max(5_000).nullable().optional(),
        kcalPerUnit: z.number().int().min(0).max(CAPS.itemKcal, "An item can be at most 5,000 kcal"),
        nutrientsPerUnit: ownNutrients.nullable().optional(),
    }),
};
