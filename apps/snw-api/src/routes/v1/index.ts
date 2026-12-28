import { Router } from "express";
import authRoutes from "./authRoutes";
import consentRoutes from "./consentRoutes";
import meRoutes from "./meRoutes";
import { mealRoutes, myFoodRoutes, usualMealRoutes } from "./mealRoutes";

// `/snw/api/v1/...`: one line per area, each area's routes in its own file.
const router = Router();

router.use("/auth", authRoutes);
router.use("/me", meRoutes);
router.use("/consent", consentRoutes);
router.use("/meals", mealRoutes);
router.use("/usual-meals", usualMealRoutes);
router.use("/my-foods", myFoodRoutes);

export default router;
