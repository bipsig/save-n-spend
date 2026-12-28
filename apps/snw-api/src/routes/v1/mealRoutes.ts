import { Router } from "express";
import * as c from "../../controllers/mealController";
import { dataRoute } from "../../middleware/dataRoute";
import { withIdempotency } from "../../middleware/idempotency";
import { validate } from "../../middleware/validate";
import { createMealSchemas, createUsualSchemas, listMealSchemas, mealIdSchemas, myFoodKeySchemas, patchMealSchemas, putMyFoodSchemas } from "../../schemas/mealSchema";

export const mealRoutes = Router();
mealRoutes.use(dataRoute);
mealRoutes.get("/", validate(listMealSchemas), c.listMeals);
mealRoutes.post("/", validate(createMealSchemas), withIdempotency(), c.createMeal);
mealRoutes.patch("/:id", validate(patchMealSchemas), withIdempotency(), c.patchMeal);
mealRoutes.delete("/:id", validate(mealIdSchemas), c.deleteMeal);

export const usualMealRoutes = Router();
usualMealRoutes.use(dataRoute);
usualMealRoutes.get("/", c.listUsualMeals);
usualMealRoutes.post("/", validate(createUsualSchemas), withIdempotency(), c.createUsualMeal);
usualMealRoutes.delete("/:id", validate(mealIdSchemas), c.deleteUsualMeal);

export const myFoodRoutes = Router();
myFoodRoutes.use(dataRoute);
myFoodRoutes.get("/", c.listMyFoods);
myFoodRoutes.put("/:key", validate(putMyFoodSchemas), withIdempotency(), c.putMyFood);
myFoodRoutes.delete("/:key", validate(myFoodKeySchemas), c.deleteMyFood);
