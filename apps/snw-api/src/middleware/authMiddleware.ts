import type { NextFunction, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import User from "../models/User";
import { AppError } from "../utils/AppError";
import { verifyAccessToken } from "../utils/tokens";

export const AUTH_MESSAGES = {
    signIn: "Please sign in again",
    sessionEnded: "Your session has ended. Please sign in again",
    closed: "This account was closed. Sign in to reopen it",
} as const;

/**
 * A valid Snack n Sweat access token for a user that still exists, isn't closed, and whose tokens
 * haven't been revoked since it was issued. One primary-key read per request. A failed read is passed on as
 * the 500 it is, never a 401, so a database hiccup can't sign anyone out.
 *
 * A Save n Spend token fails here twice over: another secret, and no `aud`.
 */
export const protect = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
    if (!token) return next(AppError.unauthenticated(AUTH_MESSAGES.signIn));

    const claims = verifyAccessToken(token);
    if (!claims || !isValidObjectId(claims.sub)) return next(AppError.unauthenticated(AUTH_MESSAGES.sessionEnded));

    let user: { deactivatedAt?: Date | null; tokensValidAfter?: Date | null; consent?: { noticeVersion?: number } } | null;
    try {
        user = await User.findById(claims.sub).select("deactivatedAt tokensValidAfter consent.noticeVersion").lean();
    }
    catch (err) {
        return next(err);
    }
    if (!user) return next(AppError.unauthenticated(AUTH_MESSAGES.signIn));
    if (user.deactivatedAt) return next(AppError.unauthenticated(AUTH_MESSAGES.closed));
    if (user.tokensValidAfter && Date.parse(claims.loginTime) <= user.tokensValidAfter.getTime()) {
        return next(AppError.unauthenticated(AUTH_MESSAGES.sessionEnded));
    }

    req.snwUser = { userId: claims.sub, loginTime: claims.loginTime, noticeVersion: user.consent?.noticeVersion ?? 0 };
    next();
};
