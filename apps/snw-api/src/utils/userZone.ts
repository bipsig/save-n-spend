import type { Request } from "express";
import User from "../models/User";
import { AUTH_MESSAGES } from "../middleware/authMiddleware";
import { AppError } from "./AppError";
import { normalizeZone } from "./timezone";

/** The signed-in user's zone, for cutting days. */
export const userZone = async (req: Request): Promise<string> => {
    const user = await User.findById(req.snwUser!.userId).select("timeZone").lean();
    if (!user) throw AppError.unauthenticated(AUTH_MESSAGES.signIn);
    return normalizeZone(user.timeZone);
};
