import { Types, type ClientSession } from "mongoose";
import type { Meal, MealItem, MyFood, Page, UsualMeal } from "../contract";
import { CAPS } from "../constants";
import MealModel, { type IMeal, type IMealItem } from "../models/Meal";
import MyFoodModel, { type IMyFood } from "../models/MyFood";
import UsualMealModel, { type IUsualMeal } from "../models/UsualMeal";
import { AppError } from "../utils/AppError";
import { iso } from "../utils/dto";
import { inTransaction } from "../utils/inTransaction";
import { notFound } from "../utils/messages";
import { dayKeyInZone } from "../utils/timezone";

type WithId<T> = T & { _id: Types.ObjectId };

const itemDto = (i: IMealItem): MealItem => ({ name: i.name, foodId: i.foodId ?? null, source: i.source, qty: i.qty, unit: i.unit, grams: i.grams, kcal: i.kcal });
const total = (items: { kcal: number }[]): number => items.reduce((s, i) => s + i.kcal, 0);

export const mealDto = (m: WithId<IMeal>): Meal => ({
    _id: String(m._id), day: m.day, eatenAt: m.eatenAt.toISOString(), slot: m.slot, text: m.text ?? null, parser: m.parser,
    items: m.items.map(itemDto), kcal: m.kcal, clientId: m.clientId, createdAt: m.createdAt.toISOString(), updatedAt: m.updatedAt.toISOString(),
});
export const usualMealDto = (u: WithId<IUsualMeal>): UsualMeal => ({
    _id: String(u._id), name: u.name, items: u.items.map(itemDto), kcal: u.kcal, uses: u.uses, lastUsedAt: iso(u.lastUsedAt),
});
export const myFoodDto = (f: IMyFood): MyFood => ({ key: f.key, label: f.label, unit: f.unit, grams: f.grams ?? null, kcalPerUnit: f.kcalPerUnit, updatedAt: f.updatedAt.toISOString() });

const MEALS_A_DAY = `You can log up to ${CAPS.mealsPerDay} meals a day`;
const MEAL_SAVED = "This meal is already saved";

/**
 * shortcut: the per-day count is read before the write, outside the transaction, so two meals
 * saved at the same instant can pass 50 by one. Fine for a sanity cap; move into the transaction if it matters.
 */
const checkDayCap = async (userId: Types.ObjectId, day: string, except?: Types.ObjectId): Promise<void> => {
    const n = await MealModel.countDocuments({ userId, day, ...(except ? { _id: { $ne: except } } : {}) });
    if (n >= CAPS.mealsPerDay) throw AppError.limitReached(MEALS_A_DAY);
};

export type MealInput = { clientId: string; eatenAt: Date; slot: IMeal["slot"]; text?: string | null; parser: IMeal["parser"]; items: IMealItem[]; usualMealId?: string };

/** Saves a meal; the day comes from `eatenAt` in the user's zone and the total from the items, never from the app. */
export const createMeal = async (userId: Types.ObjectId, zone: string, input: MealInput): Promise<Meal> => {
    const day = dayKeyInZone(input.eatenAt, zone);
    await checkDayCap(userId, day);
    try {
        const meal = await inTransaction(async (session: ClientSession) => {
            if (input.usualMealId) {
                const used = await UsualMealModel.updateOne({ _id: input.usualMealId, userId }, { $inc: { uses: 1 }, $set: { lastUsedAt: new Date() } }, { session });
                if (!used.matchedCount) throw AppError.invalidReference("usualMealId", "The usual meal", "usual meals");
            }
            const [m] = await MealModel.create([{
                userId, day, eatenAt: input.eatenAt, slot: input.slot, text: input.text ?? null, parser: input.parser,
                items: input.items, kcal: total(input.items), clientId: input.clientId,
            }], { session });
            return m;
        });
        return mealDto(meal.toObject());
    }
    catch (err) {
        if ((err as { code?: number }).code === 11000) throw new AppError(409, MEAL_SAVED, { code: "duplicate" });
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
    if (patch.items) { set.items = patch.items; set.kcal = total(patch.items); }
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

const USUAL_CAP = `You can keep up to ${CAPS.usualMeals} usual meals`;
const SLOT_NAME: Record<IMeal["slot"], string> = { breakfast: "Usual breakfast", lunch: "Usual lunch", dinner: "Usual dinner", snack: "Usual snack" };

export const createUsualMeal = async (userId: Types.ObjectId, input: { name: string; items: IMealItem[] } | { name?: string; fromMealId: string }): Promise<UsualMeal> => {
    if ((await UsualMealModel.countDocuments({ userId })) >= CAPS.usualMeals) throw AppError.limitReached(USUAL_CAP);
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

const MY_FOODS_CAP = `You can keep up to ${CAPS.myFoods} of your own dishes`;

export const putMyFood = async (userId: Types.ObjectId, key: string, input: { label: string; unit: string; grams?: number | null; kcalPerUnit: number }): Promise<MyFood> => {
    const exists = await MyFoodModel.exists({ userId, key });
    if (!exists && (await MyFoodModel.countDocuments({ userId })) >= CAPS.myFoods) throw AppError.limitReached(MY_FOODS_CAP);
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
