import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { WorkoutReply } from "@snack-n-sweat/types";
import type { Valid } from "../middleware/validate";
import { createWorkoutSchemas, listWorkoutSchemas, patchWorkoutSchemas, workoutIdSchemas } from "../schemas/workoutSchema";
import { ACTIVITIES_ETAG, ACTIVITY_TABLE } from "../services/activities";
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

/** GET /activities: the Compendium table, a few KB, by ETag. */
export const getActivities = (req: Request, res: Response): void => {
    res.setHeader("ETag", ACTIVITIES_ETAG);
    res.setHeader("Cache-Control", "private, max-age=86400");
    if (req.header("if-none-match") === ACTIVITIES_ETAG) { res.status(304).end(); return; }
    reply.ok(res, ACTIVITY_TABLE);
};
