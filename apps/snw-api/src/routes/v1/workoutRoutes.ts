import { Router } from "express";
import * as c from "../../controllers/workoutController";
import { dataRoute } from "../../middleware/dataRoute";
import { withIdempotency } from "../../middleware/idempotency";
import { validate } from "../../middleware/validate";
import { createWorkoutSchemas, listWorkoutSchemas, myExerciseKeySchemas, patchWorkoutSchemas, putMyExerciseSchemas, workoutIdSchemas } from "../../schemas/workoutSchema";

export const workoutRoutes = Router();
workoutRoutes.use(dataRoute);
workoutRoutes.get("/", validate(listWorkoutSchemas), c.listWorkouts);
workoutRoutes.post("/", validate(createWorkoutSchemas), withIdempotency(), c.createWorkout);
workoutRoutes.patch("/:id", validate(patchWorkoutSchemas), withIdempotency(), c.patchWorkout);
workoutRoutes.delete("/:id", validate(workoutIdSchemas), c.deleteWorkout);

export const activityRoutes = Router();
activityRoutes.use(dataRoute);
activityRoutes.get("/", c.getActivities);

export const exerciseRoutes = Router();
exerciseRoutes.use(dataRoute);
exerciseRoutes.get("/", c.getExercises);

export const myExerciseRoutes = Router();
myExerciseRoutes.use(dataRoute);
myExerciseRoutes.get("/", c.listMyExercises);
myExerciseRoutes.put("/:key", validate(putMyExerciseSchemas), withIdempotency(), c.putMyExercise);
myExerciseRoutes.delete("/:key", validate(myExerciseKeySchemas), c.deleteMyExercise);
