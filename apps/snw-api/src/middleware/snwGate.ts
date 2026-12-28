import type { NextFunction, Request, Response } from "express";
import { isSnwReady } from "../config/db";
import { MESSAGES } from "../utils/messages";
import { sendError } from "./errorHandler";

/** 503 `paused` while snw-api's own database connection is not open, so nothing waits on a buffered query. */
export const snwGate = (_req: Request, res: Response, next: NextFunction): void => {
    if (isSnwReady()) return next();
    sendError(res, { status: 503, code: "paused", message: MESSAGES.paused, headers: { "Retry-After": "5" }, logMessage: "database not ready" });
};
