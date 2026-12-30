import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { NutrientDaysReply, Nutrients, NutrientTargetsReply, NutrientTopReply } from "@snack-n-sweat/types";
import type { Valid } from "../middleware/validate";
import { nutrientDaysSchemas, nutrientTopSchemas, putNutrientTargetsSchemas } from "../schemas/nutrientSchema";
import { nutrientDays, nutrientTop, putNutrientTargets } from "../services/nutrientDayService";
import * as reply from "../utils/response";

export const getNutrientDays = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof nutrientDaysSchemas>;
    const data: NutrientDaysReply = await nutrientDays(new Types.ObjectId(req.snwUser!.userId), query.from, query.to);
    reply.ok(res, data);
};

export const getNutrientTop = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof nutrientTopSchemas>;
    const data: NutrientTopReply = await nutrientTop(new Types.ObjectId(req.snwUser!.userId), query.key, query.from, query.to);
    reply.ok(res, data);
};

export const putTargets = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof putNutrientTargetsSchemas>;
    const data: NutrientTargetsReply = { nutrientTargets: await putNutrientTargets(new Types.ObjectId(req.snwUser!.userId), body as Nutrients) };
    reply.ok(res, data, "Targets saved");
};
