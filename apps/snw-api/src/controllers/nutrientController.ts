import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { NutrientDaysReply } from "@snack-n-sweat/types";
import type { Valid } from "../middleware/validate";
import { nutrientDaysSchemas } from "../schemas/nutrientSchema";
import { nutrientDays } from "../services/nutrientDayService";
import * as reply from "../utils/response";

export const getNutrientDays = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof nutrientDaysSchemas>;
    const data: NutrientDaysReply = await nutrientDays(new Types.ObjectId(req.snwUser!.userId), query.from, query.to);
    reply.ok(res, data);
};
