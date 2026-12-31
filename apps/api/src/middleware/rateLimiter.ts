import type { Request } from "express";
import rateLimit, { MemoryStore, type Options } from "express-rate-limit";
import { sendError } from "./errorHandler";
import { MESSAGES } from "../utils/messages";

// Every key's IP is req.ip: app.ts sets `trust proxy 1`, so behind Render's one proxy hop it is
// the client's address from X-Forwarded-For, and a client can't move it by sending its own.

/**
 * The 429 every limiter sends: the standard error shape with `requestId`, code `rate_limited`
 * and a Retry-After header (seconds until the window resets).
 */
export const rateLimitHandler = (message: string): Options["handler"] => (req, res, _next, options) => {
    const reset = (req as typeof req & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
    const seconds = reset ? Math.max(1, Math.ceil((reset.getTime() - Date.now()) / 1000)) : Math.ceil(options.windowMs / 1000);
    // express-rate-limit has usually set it already; this keeps it when it hasn't.
    const headers: Record<string, string> = res.getHeader("Retry-After") ? {} : { "Retry-After": String(seconds) };
    sendError(res, { status: 429, code: "rate_limited", message, headers });
};

const stores: MemoryStore[] = [];

/** One limiter: `max` requests per `windowMs` per key (the IP unless `key` says otherwise). */
const limiter = ({ windowMs, max, message, key }: { windowMs: number; max: number; message: string; key?: (req: Request) => string }) => {
    const store = new MemoryStore();
    stores.push(store);
    return rateLimit({
        windowMs, max, store, standardHeaders: true, legacyHeaders: false, handler: rateLimitHandler(message),
        ...(key ? { keyGenerator: key } : {}),
    });
};

/** Forgets every hit on every limiter (the tests). */
export const resetAllLimits = (): void => { for (const s of stores) void s.resetAll(); };

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const byUser = (req: Request) => req.user!.userId;

/** The IP plus the email in the body, if any: guesses at one account from one address share a
 *  counter, and one address trying several accounts gets a counter per account. */
export const authKey = (ip: string | undefined, body: unknown): string => {
    const email = (body as { email?: unknown } | undefined)?.email;
    return typeof email === "string" && email.trim() ? `${ip}|${email.trim().toLowerCase()}` : String(ip);
};

// Brute-force guard on sign-in and sign-up: 10 attempts per IP and email per 15 minutes.
export const authLimiter = limiter({ windowMs: 15 * MINUTE, max: 10, message: MESSAGES.rateLimitedAuth, key: (req) => authKey(req.ip, req.body) });

// In front of authLimiter: one address trying many emails (password spraying, a sign-up flood
// that costs a bcrypt hash and a seeded account each) stops at 30 per 15 minutes in all.
export const authIpLimiter = limiter({ windowMs: 15 * MINUTE, max: 30, message: MESSAGES.rateLimitedAuth });

// Change password takes the current password, so it is one more place a guess can be tried. After
// `protect`, so per account: 10 per 15 minutes, its own counter.
export const changePasswordLimiter = limiter({ windowMs: 15 * MINUTE, max: 10, message: MESSAGES.rateLimitedAuth, key: byUser });

// Refresh and sign-out. A phone refreshes about hourly, so this only stops a flood: 60 per IP
// per 15 minutes.
export const refreshLimiter = limiter({ windowMs: 15 * MINUTE, max: 60, message: MESSAGES.rateLimitedAuth });

// Guards the one endpoint that can wipe an account's own data. A real restore is a rare,
// deliberate act, so this is tighter than login's: 5 per IP per hour.
export const restoreLimiter = limiter({ windowMs: HOUR, max: 5, message: MESSAGES.rateLimitedRestore });

// An export reads every document the account has; people take one by hand. 10 per account per hour.
export const backupLimiter = limiter({ windowMs: HOUR, max: 10, message: MESSAGES.rateLimitedBackup, key: byUser });

// A trip import parses a CSV of up to 2,000,000 characters each time. Preview and commit share
// 60 per account per 15 minutes, well past a person fixing names and previewing again.
export const tripImportLimiter = limiter({ windowMs: 15 * MINUTE, max: 60, message: MESSAGES.rateLimitedImport, key: byUser });

// Crash reports are open without a token (a crash can happen on the sign-in screen), so they
// are capped per IP: a crash loop on one phone shouldn't flood the log. 30 per hour.
export const clientErrorLimiter = limiter({ windowMs: HOUR, max: 30, message: MESSAGES.rateLimitedReports });
