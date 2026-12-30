import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { foodTable } from "../../data/foodTable";
import { dataRoute } from "../../middleware/dataRoute";
import { byUser, rateLimitHandler } from "../../middleware/rateLimiter";
import { MESSAGES } from "../../utils/messages";

/** `If-None-Match` names this table: a list, weak or strong, or `*`. */
const isFresh = (req: Request, etag: string): boolean =>
    (req.headers["if-none-match"] ?? "").split(",").some((t) => {
        const v = t.trim().replace(/^W\//, "");
        return v === "*" || v === etag;
    });

const sendTable = async (req: Request, res: Response): Promise<void> => {
    const { etag, body, gzipped } = await foodTable();
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("Vary", "Accept-Encoding");
    if (isFresh(req, etag)) {
        res.status(304).end();
        return;
    }
    res.status(200).type("application/json");
    if (req.acceptsEncodings("gzip") === "gzip") {
        res.setHeader("Content-Encoding", "gzip");
        res.send(gzipped);
        return;
    }
    res.send(body);
};

// 10 full downloads an hour per user. A 304 is a few hundred bytes, so it isn't counted.
export const foodsLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: byUser,
    skip: async (req) => isFresh(req, (await foodTable()).etag),
    handler: rateLimitHandler(MESSAGES.rateLimited),
});

const router = Router();

// Not on design 4's requireConsent skip list, so it gets the whole data-route chain.
router.get("/", dataRoute, foodsLimiter, sendTable);

export default router;
