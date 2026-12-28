import type { RequestHandler } from "express";
import { protect } from "./authMiddleware";
import { userLimiter } from "./rateLimiter";
import { requireConsent } from "./requireConsent";

/** The chain in front of every data route (design 4): protect → per-user limiter → requireConsent. Then each route's validate and withIdempotency. */
export const dataRoute: RequestHandler[] = [protect, userLimiter, requireConsent];
