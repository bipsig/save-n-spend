import rateLimit, { MemoryStore, type Options } from "express-rate-limit";
import { sendError } from "./errorHandler";
import { MESSAGES } from "../utils/messages";

/**
 * The 429 every limiter sends: the standard error shape with `requestId`, code `rate_limited`
 * and a Retry-After header (seconds until the window resets). Pass it as a limiter's `handler`.
 */
export const rateLimitHandler = (message: string): Options["handler"] => (req, res, _next, options) => {
    const reset = (req as typeof req & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
    const seconds = reset ? Math.max(1, Math.ceil((reset.getTime() - Date.now()) / 1000)) : Math.ceil(options.windowMs / 1000);
    // express-rate-limit has usually set it already; this keeps it when it hasn't.
    const headers: Record<string, string> = res.getHeader("Retry-After") ? {} : { "Retry-After": String(seconds) };
    sendError(res, { status: 429, code: "rate_limited", message, headers });
};

// Brute-force guard on the credential endpoints (login/register). 10 attempts per IP per 15 minutes.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler(MESSAGES.rateLimitedAuth),
});

// Refresh, sign-out and moving a 7-day sign-in to a session. A phone refreshes about hourly, so
// this only stops a flood: 60 per IP per 15 minutes.
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler(MESSAGES.rateLimitedAuth),
});

// Guards the one endpoint that can wipe an account's own data. A real restore is a rare,
// deliberate act, so this is tighter than login's — 5 per IP per hour.
export const restoreLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler(MESSAGES.rateLimitedRestore),
});

/** The feedback limiter's counts, so the tests can forget them (it keys by user, not IP). */
export const feedbackStore = new MemoryStore();

// Reports a user can send in a day. The first limiter keyed by account rather than IP, so it
// sits after `protect`. Only sent reports count: a refused form doesn't use the allowance.
// shortcut: counts live in this process and a window starts at the first report, so a restart
// forgets them; move to a store in Mongo if Render ever runs more than one instance.
export const feedbackLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  store: feedbackStore,
  keyGenerator: (req) => req.user!.userId,
  skipFailedRequests: true,
  handler: rateLimitHandler(MESSAGES.rateLimitedFeedback),
});
