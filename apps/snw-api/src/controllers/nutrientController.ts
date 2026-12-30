import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { NutrientDaysReply, Nutrients, NutrientTargetsReply } from "@snack-n-sweat/types";
import type { Valid } from "../middleware/validate";
import { nutrientDaysSchemas, putNutrientTargetsSchemas } from "../schemas/nutrientSchema";
import { nutrientDays, putNutrientTargets } from "../services/nutrientDayService";
import * as reply from "../utils/response";

export const getNutrientDays = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof nutrientDaysSchemas>;
    const data: NutrientDaysReply = await nutrientDays(new Types.ObjectId(req.snwUser!.userId), query.from, query.to);
    reply.ok(res, data);
};

export const putTargets = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof putNutrientTargetsSchemas>;
    const data: NutrientTargetsReply = { nutrientTargets: await putNutrientTargets(new Types.ObjectId(req.snwUser!.userId), body as Nutrients) };
    reply.ok(res, data, "Targets saved");
};
