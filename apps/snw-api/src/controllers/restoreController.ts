import type { Request, Response } from "express";
import type { Valid } from "../middleware/validate";
import { restoreSchemas } from "../schemas/restoreSchema";
import { restore } from "../services/restoreService";
import * as reply from "../utils/response";
import { userZone } from "../utils/userZone";

/** POST /restore: the file's entries the account lacks are added; the reply counts them. */
export const postRestore = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof restoreSchemas>;
    reply.ok(res, await restore(req.snwUser!.userId, await userZone(req), body), "Restore done");
};
