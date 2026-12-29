import type { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/AppError";
import { MESSAGES } from "../utils/messages";

// Lists of account ids kept in Render's environment, comma-separated, as in Save n Spend. Read
// on every request, so adding or removing someone is a Render change, never a release, and
// nothing about it is stored in snw_users where an API call could grant it.

/** Is this user id in the comma-separated env var `name`? An unset or empty var lists nobody. */
export const isListed = (name: string, userId: string | undefined): boolean =>
    !!userId && (process.env[name] ?? "").split(",").some((id) => id.trim() === userId);

/** After `protect` on POST /feedback: a user on SNW_FEEDBACK_BLOCKED_USER_IDS can't send reports.
 *  Everything else keeps working for them, reading their own reports included. */
export const refuseBlockedReporter = (req: Request, _res: Response, next: NextFunction): void => {
    if (isListed("SNW_FEEDBACK_BLOCKED_USER_IDS", req.snwUser?.userId)) return next(AppError.forbidden(MESSAGES.feedbackBlocked));
    next();
};

/** May this user triage reports? Account ids in SNW_TRIAGE_USER_IDS; nobody when it is unset. */
export const canTriage = (userId: string | undefined): boolean => isListed("SNW_TRIAGE_USER_IDS", userId);

/** After `protect` on every /triage route: anyone not on SNW_TRIAGE_USER_IDS gets the answer an
 *  unknown route gets, so the routes aren't advertised. Triage is the one cross-user read. */
export const requireTriage = (req: Request, _res: Response, next: NextFunction): void => {
    if (!canTriage(req.snwUser?.userId)) return next(new AppError(404, MESSAGES.routeNotFound, { code: "route_not_found" }));
    next();
};
