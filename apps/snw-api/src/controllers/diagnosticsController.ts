import type { Request, Response } from "express";
import RequestLog from "../models/RequestLog";
import type { Valid } from "../middleware/validate";
import { clientErrorSchemas } from "../schemas/diagnosticsSchema";
import { log } from "../utils/logger";
import * as reply from "../utils/response";
import { scrubQuotes } from "../utils/scrub";
import { verifyAccessToken } from "../utils/tokens";

/** The account a report came from when it carries a valid token. A report from Sign in has none,
 *  and a bad token only loses the attribution: the report is still kept. */
const reporter = (req: Request): string | null => {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
    return token ? verifyAccessToken(token)?.sub ?? null : null;
};

export const reportClientError = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof clientErrorSchemas>;
    const requestId = body.requestId ?? (res.locals.requestId as string);
    log({
        source: "app",
        route: body.screen || "unknown screen",
        requestId,
        userId: reporter(req),
        message: scrubQuotes(body.message),
        stack: body.stack ? scrubQuotes(body.stack) : null,
        appVersion: body.appVersion ?? req.header("x-app-version") ?? null,
    });
    reply.ok(res, { requestId }, "Report received");
};

/** The caller's own last 50 rows, newest first. No stack: it's for whoever reads the server log. */
export const recentRequests = async (req: Request, res: Response): Promise<void> => {
    const rows = await RequestLog.find({ userId: req.snwUser!.userId })
        .sort({ createdAt: -1 })
        .limit(50)
        .select("-_id -userId -stack")
        .lean();
    reply.ok(res, rows.map((r) => ({ ...r, source: r.source ?? "api" })), "Requests fetched");
};
