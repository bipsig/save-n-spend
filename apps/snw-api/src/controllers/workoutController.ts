import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { ListReply, MyExercise, MyExerciseReply, WorkoutReply } from "@snack-n-sweat/types";
import type { Valid } from "../middleware/validate";
import { EXERCISES_ETAG, EXERCISE_TABLE } from "../data/exercises";
import { createWorkoutSchemas, listWorkoutSchemas, myExerciseKeySchemas, patchWorkoutSchemas, putMyExerciseSchemas, workoutIdSchemas } from "../schemas/workoutSchema";
import { ACTIVITIES_ETAG, ACTIVITY_TABLE } from "../services/activities";
import * as exercises from "../services/exercises";
import * as workouts from "../services/workoutService";
import * as reply from "../utils/response";
import { userZone } from "../utils/userZone";

const me = (req: Request) => new Types.ObjectId(req.snwUser!.userId);

export const createWorkout = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createWorkoutSchemas>;
    const data: WorkoutReply = { workout: await workouts.createWorkout(me(req), await userZone(req), body) };
    reply.created(res, data, "Workout saved");
};

export const listWorkouts = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof listWorkoutSchemas>;
    reply.ok(res, await workouts.listWorkouts(me(req), query));
};

export const patchWorkout = async (req: Request, res: Response): Promise<void> => {
    const { params, body } = req.valid as Valid<typeof patchWorkoutSchemas>;
    const data: WorkoutReply = { workout: await workouts.updateWorkout(me(req), await userZone(req), params.id, body) };
    reply.ok(res, data, "Workout saved");
};

export const deleteWorkout = async (req: Request, res: Response): Promise<void> => {
    const { params } = req.valid as Valid<typeof workoutIdSchemas>;
    await workouts.deleteWorkout(me(req), params.id);
    reply.noContent(res);
};

const sendByEtag = (req: Request, res: Response, etag: string, data: unknown): void => {
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, max-age=86400");
    if (req.header("if-none-match") === etag) { res.status(304).end(); return; }
    reply.ok(res, data);
};

/** GET /activities: the Compendium table, a few KB, by ETag. */
export const getActivities = (req: Request, res: Response): void => sendByEtag(req, res, ACTIVITIES_ETAG, ACTIVITY_TABLE);

/** GET /exercises: the built-in exercise list, by ETag. */
export const getExercises = (req: Request, res: Response): void => sendByEtag(req, res, EXERCISES_ETAG, EXERCISE_TABLE);

export const listMyExercises = async (req: Request, res: Response): Promise<void> => {
    const data: ListReply<MyExercise> = { items: await exercises.listMyExercises(me(req)) };
    reply.ok(res, data);
};

export const putMyExercise = async (req: Request, res: Response): Promise<void> => {
    const { params, body } = req.valid as Valid<typeof putMyExerciseSchemas>;
    const data: MyExerciseReply = { myExercise: await exercises.putMyExercise(me(req), params.key, body) };
    reply.ok(res, data, "Exercise saved");
};

export const deleteMyExercise = async (req: Request, res: Response): Promise<void> => {
    const { params } = req.valid as Valid<typeof myExerciseKeySchemas>;
    await exercises.deleteMyExercise(me(req), params.key);
    reply.noContent(res);
};
