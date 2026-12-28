import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { ListReply, MealReply, MyFoodReply, UsualMealReply } from "@snack-n-sweat/types";
import type { Valid } from "../middleware/validate";
import { createMealSchemas, createUsualSchemas, listMealSchemas, mealIdSchemas, myFoodKeySchemas, patchMealSchemas, putMyFoodSchemas } from "../schemas/mealSchema";
import * as meals from "../services/mealService";
import * as reply from "../utils/response";
import { userZone } from "../utils/userZone";

const me = (req: Request) => new Types.ObjectId(req.snwUser!.userId);

export const createMeal = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createMealSchemas>;
    const data: MealReply = { meal: await meals.createMeal(me(req), await userZone(req), body) };
    reply.created(res, data, "Meal saved");
};

export const listMeals = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof listMealSchemas>;
    reply.ok(res, await meals.listMeals(me(req), query));
};

export const patchMeal = async (req: Request, res: Response): Promise<void> => {
    const { params, body } = req.valid as Valid<typeof patchMealSchemas>;
    const data: MealReply = { meal: await meals.updateMeal(me(req), await userZone(req), params.id, body) };
    reply.ok(res, data, "Meal saved");
};

export const deleteMeal = async (req: Request, res: Response): Promise<void> => {
    const { params } = req.valid as Valid<typeof mealIdSchemas>;
    await meals.deleteMeal(me(req), params.id);
    reply.noContent(res);
};

export const listUsualMeals = async (req: Request, res: Response): Promise<void> => {
    const data: ListReply<unknown> = { items: await meals.listUsualMeals(me(req)) };
    reply.ok(res, data);
};

export const createUsualMeal = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createUsualSchemas>;
    const data: UsualMealReply = { usualMeal: await meals.createUsualMeal(me(req), body) };
    reply.created(res, data, "Saved as a usual meal");
};

export const deleteUsualMeal = async (req: Request, res: Response): Promise<void> => {
    const { params } = req.valid as Valid<typeof mealIdSchemas>;
    await meals.deleteUsualMeal(me(req), params.id);
    reply.noContent(res);
};

export const listMyFoods = async (req: Request, res: Response): Promise<void> => {
    const data: ListReply<unknown> = { items: await meals.listMyFoods(me(req)) };
    reply.ok(res, data);
};

export const putMyFood = async (req: Request, res: Response): Promise<void> => {
    const { params, body } = req.valid as Valid<typeof putMyFoodSchemas>;
    const data: MyFoodReply = { myFood: await meals.putMyFood(me(req), params.key, body) };
    reply.ok(res, data, "Saved");
};

export const deleteMyFood = async (req: Request, res: Response): Promise<void> => {
    const { params } = req.valid as Valid<typeof myFoodKeySchemas>;
    await meals.deleteMyFood(me(req), params.key);
    reply.noContent(res);
};
