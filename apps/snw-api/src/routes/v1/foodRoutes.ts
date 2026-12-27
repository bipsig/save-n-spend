import fs from "fs";
import path from "path";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import type { ApiOk, FoodTable } from "../../contract";
import { sendError } from "../../middleware/errorHandler";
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

// shortcut: keyed by IP and with its own 429, because protect (SNW-4) and the shared
// rateLimitHandler are not on this branch yet; key by user id and use the shared handler then.
// A 304 is a few hundred bytes, so only full downloads count.
const foodsLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skip: async (req) => isFresh(req, (await load()).etag),
    handler: (_req, res) => sendError(res, { status: 429, code: "rate_limited", message: MESSAGES.rateLimited }),
});

const router = Router();

router.get("/", foodsLimiter, sendTable);

export default router;
