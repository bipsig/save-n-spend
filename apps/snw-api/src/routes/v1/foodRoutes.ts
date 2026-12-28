import fs from "fs";
import path from "path";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import type { ApiOk, FoodTable } from "@snack-n-sweat/types";
import { dataRoute } from "../../middleware/dataRoute";
import { byUser, rateLimitHandler } from "../../middleware/rateLimiter";
import { MESSAGES } from "../../utils/messages";

// src/routes/v1 and dist/routes/v1 sit at the same depth, so this finds the checked-in table
// from ts-node and from the build alike (tsc copies no JSON it isn't asked to import, and
// importing 1.3 MB of JSON would make tsc type it).
const TABLE_FILE = path.resolve(__dirname, "../../../src/data/foods.v1.json");

type Served = { etag: string; body: string };
let served: Promise<Served> | null = null;

/** Read and serialised once, on the first request that needs the body (design 6.2). */
const load = (): Promise<Served> => {
    if (!served) {
        served = fs.promises.readFile(TABLE_FILE, "utf8").then((text) => {
            const file = JSON.parse(text) as FoodTable;
            const data: FoodTable = { version: file.version, foods: file.foods, aliases: file.aliases, portions: file.portions };
            const body: ApiOk<FoodTable> = { success: true, statusCode: 200, message: "Success", data };
            return { etag: `"foods-v${file.version}"`, body: JSON.stringify(body) };
        });
        served.catch(() => { served = null; });
    }
    return served;
};

/** `If-None-Match` names this table: a list, weak or strong, or `*`. */
const isFresh = (req: Request, etag: string): boolean =>
    (req.headers["if-none-match"] ?? "").split(",").some((t) => {
        const v = t.trim().replace(/^W\//, "");
        return v === "*" || v === etag;
    });

const sendTable = async (req: Request, res: Response): Promise<void> => {
    const { etag, body } = await load();
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, max-age=86400");
    if (isFresh(req, etag)) {
        res.status(304).end();
        return;
    }
    res.status(200).type("application/json").send(body);
};

// 10 full downloads an hour per user. A 304 is a few hundred bytes, so it isn't counted.
export const foodsLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: byUser,
    skip: async (req) => isFresh(req, (await load()).etag),
    handler: rateLimitHandler(MESSAGES.rateLimited),
});

const router = Router();

// Not on design 4's requireConsent skip list, so it gets the whole data-route chain.
router.get("/", dataRoute, foodsLimiter, sendTable);

export default router;
