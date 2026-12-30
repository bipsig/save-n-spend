import { Types, type ClientSession } from "mongoose";
import type { Meal, MealItem, MyFood, Page, UsualMeal } from "@snack-n-sweat/types";
import { CAPS } from "../constants";
import { foodTable } from "../data/foodTable";
import MealModel, { type ILoggedItem, type IMeal, type IMealItem } from "../models/Meal";
import MyFoodModel, { type IMyFood } from "../models/MyFood";
import UsualMealModel, { type IUsualMeal } from "../models/UsualMeal";
import { AppError } from "../utils/AppError";
import { iso } from "../utils/dto";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES, notFound } from "../utils/messages";
import { dayKeyInZone } from "../utils/timezone";
import { itemNutrients, mealNutrients, savedNutrients } from "./nutrients";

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

/**
 * The items with their nutrients and the meal's, from the table as it is now (SNW-67 design 4.2);
 * pinned once saved. The phone's figures are never read: it can't send any.
 * shortcut: own figures have no nutrients until batch 3 adds them, so `mine` items are not tracked yet.
 */
export const withNutrients = async (items: IMealItem[]): Promise<{ items: ILoggedItem[]; nutrients: NonNullable<IMeal["nutrients"]> }> => {
    const table = await foodTable();
    const per = items.map((i) => itemNutrients(i, (id) => table.byId.get(id)));
    return { items: items.map((i, k) => ({ ...i, nutrients: per[k] })), nutrients: { v: table.version, ...mealNutrients(per) } };
};
export const usualMealDto = (u: WithId<IUsualMeal>): UsualMeal => ({
    _id: String(u._id), name: u.name, items: u.items.map(itemDto), kcal: u.kcal, uses: u.uses, lastUsedAt: iso(u.lastUsedAt),
});
export const myFoodDto = (f: IMyFood): MyFood => ({ key: f.key, label: f.label, unit: f.unit, grams: f.grams ?? null, kcalPerUnit: f.kcalPerUnit, updatedAt: f.updatedAt.toISOString() });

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
    const worked = await withNutrients(input.items);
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
        const worked = await withNutrients(patch.items);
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

export const putMyFood = async (userId: Types.ObjectId, key: string, input: { label: string; unit: string; grams?: number | null; kcalPerUnit: number }): Promise<MyFood> => {
    const exists = await MyFoodModel.exists({ userId, key });
    if (!exists && (await MyFoodModel.countDocuments({ userId })) >= CAPS.myFoods) throw AppError.limitReached(MESSAGES.myFoodsCap);
    const doc = await MyFoodModel.findOneAndUpdate(
        { userId, key },
        { $set: { label: input.label, unit: input.unit, grams: input.grams ?? null, kcalPerUnit: input.kcalPerUnit } },
        { new: true, upsert: true, setDefaultsOnInsert: true },
    ).lean();
    return myFoodDto(doc!);
};

export const deleteMyFood = async (userId: Types.ObjectId, key: string): Promise<void> => {
    const r = await MyFoodModel.deleteOne({ userId, key });
    if (!r.deletedCount) throw AppError.notFound(notFound("dish of yours"));
};
