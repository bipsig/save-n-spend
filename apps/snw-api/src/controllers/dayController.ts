import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { DayReply, GoalsReply, MonthReply, StatusReply, WaterReply, WeightReply, WeightsReply } from "@snack-n-sweat/types";
import { isSnwReady } from "../config/db";
import { CURRENT_NOTICE_VERSION } from "../constants";
import type { Valid } from "../middleware/validate";
import { daySchemas, listWeightSchemas, monthSchemas, putGoalsSchemas, putWaterSchemas, putWeightSchemas, weightDaySchemas } from "../schemas/daySchema";
import * as days from "../services/dayService";
import { getMonth as monthOf } from "../services/monthService";
import * as reply from "../utils/response";
import { userZone } from "../utils/userZone";

const me = (req: Request) => new Types.ObjectId(req.snwUser!.userId);

export const getDay = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof daySchemas>;
    const data: DayReply = await days.getDay(me(req), await userZone(req), query.date);
    reply.ok(res, data);
};

export const getMonth = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof monthSchemas>;
    const data: MonthReply = await monthOf(me(req), await userZone(req), query.month);
    reply.ok(res, data);
};

export const putWeight = async (req: Request, res: Response): Promise<void> => {
    const { params, body } = req.valid as Valid<typeof putWeightSchemas>;
    const data: WeightReply = { weight: await days.putWeight(me(req), await userZone(req), params.day, body.weightG) };
    reply.ok(res, data, "Weight saved");
};

export const deleteWeight = async (req: Request, res: Response): Promise<void> => {
    const { params } = req.valid as Valid<typeof weightDaySchemas>;
    await days.deleteWeight(me(req), params.day);
    reply.noContent(res);
};

export const listWeights = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof listWeightSchemas>;
    const data: WeightsReply = await days.listWeights(me(req), await userZone(req), query.range);
    reply.ok(res, data);
};

export const putWater = async (req: Request, res: Response): Promise<void> => {
    const { params, body } = req.valid as Valid<typeof putWaterSchemas>;
    const data: WaterReply = await days.putWater(me(req), await userZone(req), params.day, body.glasses);
    reply.ok(res, data, "Saved");
};

export const putGoals = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof putGoalsSchemas>;
    const data: GoalsReply = { goals: await days.putGoals(me(req), await userZone(req), body) };
    reply.ok(res, data, "Goals saved");
};

/** No sign-in, and outside the gate: answers `available: false` while the database is closed. */
export const getStatus = (_req: Request, res: Response): void => {
    const data: StatusReply = { available: isSnwReady(), currentNotice: CURRENT_NOTICE_VERSION };
    reply.ok(res, data);
};
