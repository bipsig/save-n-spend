import type { NextFunction, Request, Response } from "express";
import { sendError } from "./errorHandler";
import { MESSAGES } from "../utils/messages";

/** A request that carries a body must send it as JSON; an empty body is fine with any type. */
export const requireJsonBody = (req: Request, res: Response, next: NextFunction): void => {
    const length = Number(req.headers["content-length"] ?? 0);
    const hasBody = req.headers["transfer-encoding"] !== undefined || length > 0;
    if (hasBody && !req.is("application/json")) {
        sendError(res, { status: 400, code: "invalid_json", message: MESSAGES.invalidJson, logMessage: `body sent as ${req.headers["content-type"] ?? "no content type"}` });
        return;
    }
    next();
};
