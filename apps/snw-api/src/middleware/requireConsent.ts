import type { NextFunction, Request, Response } from "express";
import { CURRENT_NOTICE_VERSION } from "../constants";
import { AppError } from "../utils/AppError";

export const CONSENT_MESSAGE = "The notice has changed. Read it and agree to keep using Snack n Sweat";

/**
 * After `protect`: 403 `consent_update_required` while the user agreed to an older notice than
 * the current one. Not on `/auth/*`, GET /me, PUT /consent, DELETE /me, GET /export or
 * GET /status, so the person can always read their account, take a copy of their data, agree
 * again, or leave.
 */
export const requireConsent = (req: Request, _res: Response, next: NextFunction): void => {
    if ((req.snwUser?.noticeVersion ?? 0) < CURRENT_NOTICE_VERSION) {
        return next(new AppError(403, CONSENT_MESSAGE, { code: "consent_update_required" }));
    }
    next();
};
