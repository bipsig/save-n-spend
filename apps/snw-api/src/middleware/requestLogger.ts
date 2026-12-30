import type { NextFunction, Request, Response } from "express";
import { isRequestId, makeRequestId } from "../utils/requestId";
import { log } from "../utils/logger";

// A reference per request (the phone's `X-Request-Id` when well formed) and one log line once
// it's answered. Logged: method, route pattern, status, time, who. Never the body or the query.

const SKIP = new Set(["/health"]);

/** `/snw/api/v1/meals/6a76…c688?x=1` → `/snw/api/v1/meals/:id`; a dish key in the URL becomes
 *  `:key` and a day key `:day`, so the log doesn't say which days were touched. */
export const routePattern = (url: string): string =>
    (url.split("?")[0]
        .replace(/\/[a-f0-9]{24}(?=\/|$)/gi, "/:id")
        .replace(/\/\d{4}-\d{2}-\d{2}(?=\/|$)/g, "/:day")
        .replace(/\/my-foods\/[^/]+/, "/my-foods/:key")
        .replace(/\/my-exercises\/[^/]+/, "/my-exercises/:key")
        .replace(/\/exercises\/[^/]+\/history/, "/exercises/:key/history")
        .replace(/\/+$/, "")) || "/";

export const requestLogger = (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.header("x-request-id");
    const requestId = isRequestId(incoming) ? incoming : makeRequestId();
    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    if (SKIP.has(req.path)) return next();

    const started = process.hrtime.bigint();
    res.on("finish", () => {
        log({
            route: `${req.method} ${routePattern(req.originalUrl)}`,
            requestId,
            userId: req.snwUser?.userId ?? null,
            status: res.statusCode,
            durationMs: Math.round(Number(process.hrtime.bigint() - started) / 1e6),
            message: (res.locals.errorMessage as string | undefined) ?? null,
            stack: (res.locals.errorStack as string | undefined) ?? null,
            appVersion: req.header("x-app-version") ?? null,
        });
    });
    next();
};
