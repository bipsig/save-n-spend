import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { Valid } from "../middleware/validate";
import { weekReviewSchemas } from "../schemas/reviewSchema";
import { buildWeek } from "../services/reviewService";
import * as reply from "../utils/response";
import { userZone } from "../utils/userZone";

export const getWeek = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof weekReviewSchemas>;
    reply.ok(res, await buildWeek(new Types.ObjectId(req.snwUser!.userId), await userZone(req), query.start));
};
