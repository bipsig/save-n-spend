import { Types, type ClientSession } from "mongoose";
import type { Meal, MealItem, MyFood, OwnNutrients, Page, UsualMeal } from "@snack-n-sweat/types";
import { CAPS } from "../constants";
import { foodTable } from "../data/foodTable";
import MealModel, { type ILoggedItem, type IMeal, type IMealItem } from "../models/Meal";
import MyFoodModel, { type IMyFood } from "../models/MyFood";
import UsualMealModel, { type IUsualMeal } from "../models/UsualMeal";
import { AppError } from "../utils/AppError";
import { iso, nutrientMap } from "../utils/dto";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES, notFound } from "../utils/messages";
import { dayKeyInZone } from "../utils/timezone";
import { itemNutrients, mealNutrients, savedNutrients, type OwnFigure } from "./nutrients";

type WithId<T> = T & { _id: Types.ObjectId };

const itemDto = (i: IMealItem): MealItem => ({ name: i.name, foodId: i.foodId ?? null, source: i.source, qty: i.qty, unit: i.unit, grams: i.grams, kcal: i.kcal });
const loggedItemDto = (i: ILoggedItem): MealItem => ({ ...itemDto(i), nutrients: i.nutrients ?? null });
const total = (items: { kcal: number }[]): number => items.reduce((s, i) => s + i.kcal, 0);

const mealNutrientsDto = (m: IMeal): Meal["nutrients"] => {
    const saved = savedNutrients(m);
    return saved ? { n: saved.n ?? {}, miss: saved.miss ?? {} } : null;
};

export const mealDto = (m: WithId<IMeal>): Meal => ({
    _id: String(m._id), day: m.day, eatenAt: m.eatenAt.toISOString(), slot: m.slot, text: m.text ?? null, parser: m.parser,
    items: m.items.map(loggedItemDto), kcal: m.kcal, nutrients: mealNutrientsDto(m),
    clientId: m.clientId, createdAt: m.createdAt.toISOString(), updatedAt: m.updatedAt.toISOString(),
});

/** The user's own figures that `mine` items name, by key, for the nutrient math. */
export const ownFigures = async (userId: Types.ObjectId, items: IMealItem[]): Promise<Map<string, OwnFigure>> => {
    const keys = [...new Set(items.filter((i) => i.source === "mine" && i.foodId?.startsWith("mine:")).map((i) => i.foodId!.slice(5)))];
    if (!keys.length) return new Map();
    const docs = await MyFoodModel.find({ userId, key: { $in: keys } }, { key: 1, kcalPerUnit: 1, nutrientsPerUnit: 1 }).lean();
    return new Map(docs.map((d) => [d.key, { kcalPerUnit: d.kcalPerUnit, nutrientsPerUnit: nutrientMap(d.nutrientsPerUnit) }]));
};

/**
 * The items with their nutrients and the meal's, from the table and the user's own figures as
 * they are now (SNW-67 design 4.2); pinned once saved. The phone's figures are never read: it
 * can't send any.
 */
export const withNutrients = async (items: IMealItem[], own: Map<string, OwnFigure>): Promise<{ items: ILoggedItem[]; nutrients: NonNullable<IMeal["nutrients"]> }> => {
    const table = await foodTable();
    const per = items.map((i) => itemNutrients(i, (id) => table.byId.get(id), (key) => own.get(key)));
    return { items: items.map((i, k) => ({ ...i, nutrients: per[k] })), nutrients: { v: table.version, ...mealNutrients(per) } };
};
export const usualMealDto = (u: WithId<IUsualMeal>): UsualMeal => ({
    _id: String(u._id), name: u.name, items: u.items.map(itemDto), kcal: u.kcal, uses: u.uses, lastUsedAt: iso(u.lastUsedAt),
});
/** Own nutrients as sent: null when none was typed, and only the keys typed (a blank is never 0). */
export const ownNutrientsDto = (stored: OwnNutrients | null | undefined): OwnNutrients | null => {
    const n = nutrientMap(stored);
    return Object.keys(n).length ? n : null;
};

export const myFoodDto = (f: IMyFood): MyFood => ({
    key: f.key, label: f.label, unit: f.unit, grams: f.grams ?? null, kcalPerUnit: f.kcalPerUnit, nutrientsPerUnit: ownNutrientsDto(f.nutrientsPerUnit), updatedAt: f.updatedAt.toISOString(),
});

/**
 * shortcut: the per-day count is read before the write, outside the transaction, so two meals
 * saved at the same instant can pass 50 by one. Fine for a sanity cap; move into the transaction if it matters.
 */
const checkDayCap = async (userId: Types.ObjectId, day: string, except?: Types.ObjectId): Promise<void> => {
    const n = await MealModel.countDocuments({ userId, day, ...(except ? { _id: { $ne: except } } : {}) });
    if (n >= CAPS.mealsPerDay) throw AppError.limitReached(MESSAGES.mealsPerDayCap);
};

export type MealInput = { clientId: string; eatenAt: Date; slot: IMeal["slot"]; text?: string | null; parser: IMeal["parser"]; items: IMealItem[]; usualMealId?: string };

/** Saves a meal; the day comes from `eatenAt` in the user's zone and the total from the items, never from the app. */
export const createMeal = async (userId: Types.ObjectId, zone: string, input: MealInput): Promise<Meal> => {
    const day = dayKeyInZone(input.eatenAt, zone);
    await checkDayCap(userId, day);
    const worked = await withNutrients(input.items, await ownFigures(userId, input.items));
    try {
        const meal = await inTransaction(async (session: ClientSession) => {
            if (input.usualMealId) {
                const used = await UsualMealModel.updateOne({ _id: input.usualMealId, userId }, { $inc: { uses: 1 }, $set: { lastUsedAt: new Date() } }, { session });
                if (!used.matchedCount) throw AppError.invalidReference("usualMealId", "The usual meal", "usual meals");
            }
            const [m] = await MealModel.create([{
                userId, day, eatenAt: input.eatenAt, slot: input.slot, text: input.text ?? null, parser: input.parser,
                items: worked.items, kcal: total(input.items), nutrients: worked.nutrients, clientId: input.clientId,
            }], { session });
            return m;
        });
        return mealDto(meal.toObject());
    }
    catch (err) {
        if ((err as { code?: number }).code === 11000) throw new AppError(409, MESSAGES.mealSaved, { code: "duplicate" });
        throw err;
    }
};

export const updateMeal = async (userId: Types.ObjectId, zone: string, id: string, patch: Partial<Omit<MealInput, "clientId" | "usualMealId">>): Promise<Meal> => {
    const set: Record<string, unknown> = {};
    if (patch.eatenAt) {
        set.eatenAt = patch.eatenAt;
        set.day = dayKeyInZone(patch.eatenAt, zone);
        await checkDayCap(userId, set.day as string, new Types.ObjectId(id));
    }
    if (patch.slot) set.slot = patch.slot;
    if (patch.text !== undefined) set.text = patch.text;
    if (patch.parser) set.parser = patch.parser;
    if (patch.items) {
        const worked = await withNutrients(patch.items, await ownFigures(userId, patch.items));
        Object.assign(set, { items: worked.items, kcal: total(patch.items), nutrients: worked.nutrients });
    }
    const meal = await MealModel.findOneAndUpdate({ _id: id, userId }, { $set: set }, { new: true }).lean();
    if (!meal) throw AppError.notFound(notFound("meal"));
    return mealDto(meal);
};

export const deleteMeal = async (userId: Types.ObjectId, id: string): Promise<void> => {
    const r = await MealModel.deleteOne({ _id: id, userId });
    if (!r.deletedCount) throw AppError.notFound(notFound("meal"));
};

export const listMeals = async (userId: Types.ObjectId, q: { from: string; to: string; page: number; limit: number }): Promise<Page<Meal>> => {
    const filter = { userId, day: { $gte: q.from, $lte: q.to } };
    const [rows, totalRows] = await Promise.all([
        MealModel.find(filter).sort({ day: -1, eatenAt: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
        MealModel.countDocuments(filter),
    ]);
    return { items: rows.map(mealDto), page: q.page, limit: q.limit, hasNextPage: q.page * q.limit < totalRows, total: totalRows };
};

export const listUsualMeals = async (userId: Types.ObjectId): Promise<UsualMeal[]> =>
    (await UsualMealModel.find({ userId }).sort({ lastUsedAt: -1, createdAt: -1, _id: -1 }).lean()).map(usualMealDto);

const SLOT_NAME: Record<IMeal["slot"], string> = { breakfast: "Usual breakfast", lunch: "Usual lunch", dinner: "Usual dinner", snack: "Usual snack" };

export const createUsualMeal = async (userId: Types.ObjectId, input: { name: string; items: IMealItem[] } | { name?: string; fromMealId: string }): Promise<UsualMeal> => {
    if ((await UsualMealModel.countDocuments({ userId })) >= CAPS.usualMeals) throw AppError.limitReached(MESSAGES.usualMealsCap);
    let name: string;
    let items: IMealItem[];
    if ("fromMealId" in input) {
        const meal = await MealModel.findOne({ _id: input.fromMealId, userId }).lean();
        if (!meal) throw AppError.invalidReference("fromMealId", "The meal", "meals");
        name = input.name ?? SLOT_NAME[meal.slot];
        items = meal.items;
    }
    else {
        name = input.name;
        items = input.items;
    }
    const doc = await UsualMealModel.create({ userId, name, items, kcal: total(items) });
    return usualMealDto(doc.toObject());
};

export const deleteUsualMeal = async (userId: Types.ObjectId, id: string): Promise<void> => {
    const r = await UsualMealModel.deleteOne({ _id: id, userId });
    if (!r.deletedCount) throw AppError.notFound(notFound("usual meal"));
};

export const listMyFoods = async (userId: Types.ObjectId): Promise<MyFood[]> =>
    (await MyFoodModel.find({ userId }).sort({ label: 1, key: 1 }).lean()).map(myFoodDto);

/**
 * Replaces the figure: nutrients not sent go, because they described the old kcal (design 7.1).
 * Meals already saved keep their pinned figures.
 */
export const putMyFood = async (userId: Types.ObjectId, key: string, input: { label: string; unit: string; grams?: number | null; kcalPerUnit: number; nutrientsPerUnit?: OwnNutrients | null }): Promise<MyFood> => {
    const exists = await MyFoodModel.exists({ userId, key });
    if (!exists && (await MyFoodModel.countDocuments({ userId })) >= CAPS.myFoods) throw AppError.limitReached(MESSAGES.myFoodsCap);
    const nutrients = ownNutrientsDto(input.nutrientsPerUnit);
    const doc = await MyFoodModel.findOneAndUpdate(
        { userId, key },
        {
            $set: { label: input.label, unit: input.unit, grams: input.grams ?? null, kcalPerUnit: input.kcalPerUnit, ...(nutrients ? { nutrientsPerUnit: nutrients } : {}) },
            ...(nutrients ? {} : { $unset: { nutrientsPerUnit: 1 } }),
        },
        { new: true, upsert: true, setDefaultsOnInsert: true },
    ).lean();
    return myFoodDto(doc!);
};

export const deleteMyFood = async (userId: Types.ObjectId, key: string): Promise<void> => {
    const r = await MyFoodModel.deleteOne({ userId, key });
    if (!r.deletedCount) throw AppError.notFound(notFound("dish of yours"));
};
