import type { NextFunction, Request, Response } from "express";
import rateLimit, { type Options } from "express-rate-limit";
import { USER_READS_PER_MINUTE, USER_WRITES_PER_MINUTE } from "../constants";
import { MESSAGES } from "../utils/messages";
import { sendError } from "./errorHandler";

// snw-api's own counters: none of them shares a store with Save n Spend's limiters.

/** The 429 every limiter sends: the standard error shape, code `rate_limited`, Retry-After in seconds. */
export const rateLimitHandler = (message: string): Options["handler"] => (req, res, _next, options) => {
    const reset = (req as typeof req & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
    const seconds = reset ? Math.max(1, Math.ceil((reset.getTime() - Date.now()) / 1000)) : Math.ceil(options.windowMs / 1000);
    const headers: Record<string, string> = res.getHeader("Retry-After") ? {} : { "Retry-After": String(seconds) };
    sendError(res, { status: 429, code: "rate_limited", message, headers });
};

/** Sign-up, sign-in, change password and delete account: 10 per IP per 15 minutes. */
export const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: rateLimitHandler(MESSAGES.rateLimitedAuth),
});

export const byUser = (req: Request): string => `user:${req.snwUser?.userId ?? "none"}`;

const userReads = rateLimit({
    windowMs: 60 * 1000, limit: USER_READS_PER_MINUTE, standardHeaders: true, legacyHeaders: false,
    keyGenerator: byUser, handler: rateLimitHandler(MESSAGES.rateLimited),
});
const userWrites = rateLimit({
    windowMs: 60 * 1000, limit: USER_WRITES_PER_MINUTE, standardHeaders: true, legacyHeaders: false,
    keyGenerator: byUser, handler: rateLimitHandler(MESSAGES.rateLimited),
});

/** After `protect` on data routes: 120 reads and 30 writes a minute per user, counted apart. */
export const userLimiter = (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === "GET" || req.method === "HEAD") void userReads(req, res, next);
    else void userWrites(req, res, next);
};

/** Export builds a whole file: 10 an hour per user. */
export const exportLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
    keyGenerator: byUser, handler: rateLimitHandler(MESSAGES.rateLimitedExport),
});

/** Phone error reports carry no token (a crash can come on Sign in), so they count per IP: 30 an
 *  hour, its own counter, so a crash loop on one phone can't flood the log. */
export const clientErrorLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
    handler: rateLimitHandler(MESSAGES.rateLimitedReports),
});

/** Reports a user can send in a day: 5 per account (Save n Spend's feedbackLimiter). After
 *  `withIdempotency`, so a replayed report gets its 201 back without using the allowance, and
 *  only sent reports count: a refused form doesn't use it either.
 *  shortcut: counts live in this process and a window starts at the first report, so a restart
 *  forgets them; move to a store in Mongo if Render ever runs more than one instance. */
export const feedbackLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
    keyGenerator: byUser, skipFailedRequests: true, handler: rateLimitHandler(MESSAGES.rateLimitedFeedback),
});

/** Restore from a file reads and checks a whole export: 5 an hour per account, refused ones
 *  included (Save n Spend's restoreLimiter). */
export const restoreLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
    keyGenerator: byUser, handler: rateLimitHandler(MESSAGES.rateLimitedRestore),
});

/** For tests: forget one user's counts. */
export const resetUserLimits = (userId: string): void => {
    void userReads.resetKey(`user:${userId}`);
    void userWrites.resetKey(`user:${userId}`);
    void exportLimiter.resetKey(`user:${userId}`);
    void feedbackLimiter.resetKey(`user:${userId}`);
    void restoreLimiter.resetKey(`user:${userId}`);
};

/** Refresh and sign-out: a phone refreshes about hourly, so this only stops a flood. 60 per IP per 15 minutes. */
export const refreshLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    handler: rateLimitHandler(MESSAGES.rateLimitedAuth),
});
