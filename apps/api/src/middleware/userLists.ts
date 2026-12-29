import type { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/AppError";
import { MESSAGES } from "../utils/messages";

// Lists of account ids kept in Render's environment, comma-separated. Read on every request,
// so adding or removing someone is a Render change, never a release, and nothing about it is
// stored in the User collection where an API call could grant it.

/** Is this user id in the comma-separated env var `name`? An unset or empty var lists nobody. */
export const isListed = (name: string, userId: string | undefined): boolean =>
    !!userId && (process.env[name] ?? "").split(",").some((id) => id.trim() === userId);

/** After `protect` on POST /feedback: a user on FEEDBACK_BLOCKED_USER_IDS can't send reports.
 *  Everything else keeps working for them, reading their own reports included. */
export const refuseBlockedReporter = (req: Request, _res: Response, next: NextFunction): void => {
    if (isListed("FEEDBACK_BLOCKED_USER_IDS", req.user?.userId)) return next(AppError.forbidden(MESSAGES.feedbackBlocked));
    next();
};
