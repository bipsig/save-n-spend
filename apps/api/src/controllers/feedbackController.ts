import { Request, Response } from "express";
import type { Valid } from "../middleware/validate";
import { createFeedbackSchemas, feedbackIdSchemas, listFeedbackSchemas } from "../schemas/feedbackSchema";
import * as feedback from "../services/feedbackService";
import { tellTriage } from "../services/triageService";
import { AppError } from "../utils/AppError";
import { notFound } from "../utils/messages";
import * as reply from "../utils/response";
import { sendError } from "../middleware/errorHandler";

// Report text is never logged here: RequestLog keeps the route, status and time, not bodies.

export const createFeedback = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createFeedbackSchemas>;
    let created;
    try {
        created = await feedback.createFeedback(req.user!.userId, body);
    }
    catch (e) {
        if (!(e instanceof feedback.DailyLimitReached)) throw e;
        sendError(res, { status: 429, code: "rate_limited", message: e.message, headers: { "Retry-After": String(e.retryAfter) } });
        return;
    }
    // After the write, and never failing it: notifyUserId swallows its own errors.
    await tellTriage(created);
    reply.created(res, created, "Report sent");
};

export const listFeedback = async (req: Request, res: Response): Promise<void> => {
    const { query: { page, limit } } = req.valid as Valid<typeof listFeedbackSchemas>;
    reply.ok(res, await feedback.listFeedback(req.user!.userId, page, limit), "Reports fetched");
};

export const getFeedback = async (req: Request, res: Response): Promise<void> => {
    const { params: { id } } = req.valid as Valid<typeof feedbackIdSchemas>;
    const found = await feedback.getFeedback(req.user!.userId, id);
    if (!found) throw AppError.notFound(notFound("report"));
    reply.ok(res, found, "Report fetched");
};
