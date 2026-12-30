import { Router } from "express";
import * as c from "../../controllers/workoutController";
import { dataRoute } from "../../middleware/dataRoute";
import { withIdempotency } from "../../middleware/idempotency";
import { validate } from "../../middleware/validate";
import { createRoutineSchemas, createWorkoutSchemas, exerciseHistorySchemas, latestWorkoutSchemas, listWorkoutSchemas, myExerciseKeySchemas, patchRoutineSchemas, patchWorkoutSchemas, putMyExerciseSchemas, routineIdSchemas, workoutIdSchemas } from "../../schemas/workoutSchema";

export const workoutRoutes = Router();
workoutRoutes.use(dataRoute);
workoutRoutes.get("/", validate(listWorkoutSchemas), c.listWorkouts);
workoutRoutes.get("/latest", validate(latestWorkoutSchemas), c.getLatestWorkout);
workoutRoutes.post("/", validate(createWorkoutSchemas), withIdempotency(), c.createWorkout);
workoutRoutes.patch("/:id", validate(patchWorkoutSchemas), withIdempotency(), c.patchWorkout);
workoutRoutes.delete("/:id", validate(workoutIdSchemas), c.deleteWorkout);

export const activityRoutes = Router();
activityRoutes.use(dataRoute);
activityRoutes.get("/", c.getActivities);

export const exerciseRoutes = Router();
exerciseRoutes.use(dataRoute);
exerciseRoutes.get("/", c.getExercises);
exerciseRoutes.get("/stats", c.getExerciseStats);
exerciseRoutes.get("/:key/history", validate(exerciseHistorySchemas), c.getExerciseHistory);

export const myExerciseRoutes = Router();
myExerciseRoutes.use(dataRoute);
myExerciseRoutes.get("/", c.listMyExercises);
myExerciseRoutes.put("/:key", validate(putMyExerciseSchemas), withIdempotency(), c.putMyExercise);
myExerciseRoutes.delete("/:key", validate(myExerciseKeySchemas), c.deleteMyExercise);

export const routineRoutes = Router();
routineRoutes.use(dataRoute);
routineRoutes.get("/", c.listRoutines);
routineRoutes.post("/", validate(createRoutineSchemas), withIdempotency(), c.createRoutine);
routineRoutes.patch("/:id", validate(patchRoutineSchemas), withIdempotency(), c.patchRoutine);
routineRoutes.delete("/:id", validate(routineIdSchemas), c.deleteRoutine);
