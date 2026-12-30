import { Router } from "express";
import authRoutes from "./authRoutes";
import consentRoutes from "./consentRoutes";
import meRoutes from "./meRoutes";
import { mealRoutes, myFoodRoutes, usualMealRoutes } from "./mealRoutes";
import { activityRoutes, exerciseRoutes, myExerciseRoutes, routineRoutes, workoutRoutes } from "./workoutRoutes";
import { dayRoutes, goalRoutes, waterRoutes, weightRoutes } from "./dayRoutes";
import exportRoutes from "./exportRoutes";
import foodRoutes from "./foodRoutes";
import nutrientRoutes, { nutrientTargetRoutes } from "./nutrientRoutes";
import diagnosticsRoutes from "./diagnosticsRoutes";
import feedbackRoutes from "./feedbackRoutes";
import triageRoutes from "./triageRoutes";
import restoreRoutes from "./restoreRoutes";
import reviewRoutes from "./reviewRoutes";
import highlightRoutes from "./highlightRoutes";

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
router.use("/exercises", exerciseRoutes);
router.use("/my-exercises", myExerciseRoutes);
router.use("/routines", routineRoutes);
router.use("/weights", weightRoutes);
router.use("/water", waterRoutes);
router.use("/goals", goalRoutes);
router.use("/day", dayRoutes);
router.use("/export", exportRoutes);
router.use("/foods", foodRoutes);
router.use("/nutrients", nutrientRoutes);
router.use("/nutrient-targets", nutrientTargetRoutes);
router.use("/diagnostics", diagnosticsRoutes);
router.use("/feedback", feedbackRoutes);
router.use("/triage", triageRoutes);
router.use("/restore", restoreRoutes);
router.use("/review", reviewRoutes);
router.use("/highlights", highlightRoutes);

export default router;
