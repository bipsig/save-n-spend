import type { NextFunction, Request, Response } from "express";
import type { ApiErrorBody, ApiErrorCode, ApiIssue } from "@snack-n-sweat/types";
import { AppError, type ErrorCode } from "../utils/AppError";
import { MESSAGES, notFound } from "../utils/messages";

// Every error snw-api sends has one shape (@snack-n-sweat/types `ApiErrorBody`), Save n Spend's:
//   { success: false, statusCode, code, message, issues?, data: null, requestId }
// Library text never gets through. The real message and, for a 500, the stack go to the request
// log through res.locals, never to the client.

export type ApiFailure = {
    status: number;
    code: ErrorCode;
    message: string;
    issues?: ApiIssue[];
    headers?: Record<string, string>;
    /** For the log only. */
    logMessage?: string;
    stack?: string;
};

/** The collection segment before an id in the URL → what a person calls it. */
const THING_IN_PATH: Record<string, string> = {
    meals: "meal", "usual-meals": "usual meal", "my-foods": "dish of yours", "my-exercises": "exercise of yours", exercises: "exercise", routines: "routine", workouts: "workout", weights: "weight entry", water: "day", feedback: "report",
};

export const thingInPath = (url: string): string => {
    const known = url.split("?")[0].split("/").filter((p) => THING_IN_PATH[p]);
    return THING_IN_PATH[known[known.length - 1]] ?? "item";
};

export const defaultCode = (status: number, url: string): ApiErrorCode => {
    if (status === 401) return /\/auth\/login\/?$/.test(url.split("?")[0]) ? "invalid_credentials" : "unauthenticated";
    if (status === 403) return "consent_update_required";
    if (status === 404) return "not_found";
    if (status === 409) return "conflict";
    if (status === 413) return "body_too_large";
    if (status === 429) return "rate_limited";
    if (status === 503) return "paused";
    if (status >= 500) return "internal";
    return "invalid_input";
};

const BODY_PARSER: Record<string, Pick<ApiFailure, "status" | "code" | "message">> = {
    "entity.parse.failed": { status: 400, code: "invalid_json", message: MESSAGES.invalidJson },
    "encoding.unsupported": { status: 400, code: "invalid_json", message: MESSAGES.invalidJson },
    "charset.unsupported": { status: 400, code: "invalid_json", message: MESSAGES.invalidJson },
    "request.aborted": { status: 400, code: "invalid_json", message: MESSAGES.invalidJson },
    "request.size.invalid": { status: 400, code: "invalid_json", message: MESSAGES.invalidJson },
    "entity.too.large": { status: 413, code: "body_too_large", message: MESSAGES.bodyTooLarge },
    "parameters.too.many": { status: 413, code: "body_too_large", message: MESSAGES.bodyTooLarge },
};

/** Any thrown value → what the client is told. Pure, for tests. */
export const toFailure = (err: unknown, req: Pick<Request, "originalUrl">): ApiFailure => {
    const e = err as Record<string, any> | null | undefined;

    if (err instanceof AppError) {
        return { status: err.statusCode, code: err.code ?? defaultCode(err.statusCode, req.originalUrl), message: err.message, ...(err.issues ? { issues: err.issues } : {}) };
    }
    if (typeof e?.type === "string" && BODY_PARSER[e.type]) {
        return { ...BODY_PARSER[e.type], logMessage: e.message };
    }
    // A malformed id that reached a query: the same as a missing one.
    if (e?.name === "CastError" && (e.kind === "ObjectId" || e.kind === "ObjectID")) {
        return { status: 404, code: "not_found", message: notFound(thingInPath(req.originalUrl)), logMessage: e.message };
    }
    if (e?.code === 11000 || e?.code === 11001) {
        return { status: 409, code: "duplicate", message: MESSAGES.duplicateGeneric, logMessage: "duplicate key" };
    }
    return { status: 500, code: "internal", message: MESSAGES.internal, logMessage: e?.message ?? String(err), stack: e?.stack ?? String(err) };
};

/** Sends one error in the standard shape. Also used by the limiters, the gate and the 404 route. */
export const sendError = (res: Response, f: ApiFailure): void => {
    res.locals.errorMessage = f.logMessage ?? f.message;
    if (f.stack) res.locals.errorStack = f.stack;
    for (const [k, v] of Object.entries(f.headers ?? {})) res.setHeader(k, v);
    if (f.status === 401) res.setHeader("WWW-Authenticate", 'Bearer realm="snack-n-sweat"');
    const body: Omit<ApiErrorBody, "code"> & { code: ErrorCode } = {
        success: false,
        statusCode: f.status,
        code: f.code,
        message: f.message,
        ...(f.issues ? { issues: f.issues } : {}),
        data: null,
        requestId: res.locals.requestId ?? null,
    };
    res.status(f.status).json(body);
};

export const errorHandler = (err: unknown, req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) return next(err);
    sendError(res, toFailure(err, req));
};

export const routeNotFound = (_req: Request, res: Response): void => {
    sendError(res, { status: 404, code: "route_not_found", message: MESSAGES.routeNotFound });
};
