import type { Request, Response } from "express";
import { Types } from "mongoose";
import { getHighlights } from "../services/highlightSnapshot";
import * as reply from "../utils/response";
import { userZone } from "../utils/userZone";

export const listHighlights = async (req: Request, res: Response): Promise<void> => {
    reply.ok(res, await getHighlights(new Types.ObjectId(req.snwUser!.userId), await userZone(req)));
};
