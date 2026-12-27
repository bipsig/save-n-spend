import { Router } from "express";
import authRoutes from "./authRoutes";
import consentRoutes from "./consentRoutes";
import meRoutes from "./meRoutes";
import { mealRoutes, myFoodRoutes, usualMealRoutes } from "./mealRoutes";
import { activityRoutes, workoutRoutes } from "./workoutRoutes";

// `/snw/api/v1/...`: one line per area, each area's routes in its own file.
const router = Router();

router.use("/auth", authRoutes);
router.use("/me", meRoutes);
router.use("/consent", consentRoutes);
router.use("/meals", mealRoutes);
router.use("/usual-meals", usualMealRoutes);
router.use("/my-foods", myFoodRoutes);
router.use("/workouts", workoutRoutes);
router.use("/activities", activityRoutes);

export default router;
