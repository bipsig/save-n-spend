import { Types } from "mongoose";
import Meal from "../models/Meal";
import UsualMeal from "../models/UsualMeal";
import Weight from "../models/Weight";
import Workout from "../models/Workout";

/** GET /me `firstSteps`: whether the account has made one of each yet, for Today's Get started card. */
export type FirstSteps = { meal: boolean; workout: boolean; weight: boolean; usualMeal: boolean };

// Each read is an exists() on an index that starts with userId. GET /day can't answer these,
// since it covers one day.
export const firstStepsOf = async (userId: string): Promise<FirstSteps> => {
    const uid = new Types.ObjectId(userId);
    const [meal, workout, weight, usualMeal] = await Promise.all([
        Meal.exists({ userId: uid }),
        Workout.exists({ userId: uid }),
        Weight.exists({ userId: uid }),
        UsualMeal.exists({ userId: uid }),
    ]);
    return { meal: meal !== null, workout: workout !== null, weight: weight !== null, usualMeal: usualMeal !== null };
};
