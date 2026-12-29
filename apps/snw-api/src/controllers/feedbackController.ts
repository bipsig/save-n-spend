import type { Request, Response } from "express";
import type { Valid } from "../middleware/validate";
import { createFeedbackSchemas, feedbackIdSchemas, listFeedbackSchemas } from "../schemas/feedbackSchema";
import * as feedback from "../services/feedbackService";
import { AppError } from "../utils/AppError";
import { notFound } from "../utils/messages";
import * as reply from "../utils/response";

// Report text is never logged here: snw_requestlogs keeps the route, status and time, not bodies.

export const createFeedback = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createFeedbackSchemas>;
    reply.created(res, await feedback.createFeedback(req.snwUser!.userId, body), "Report sent");
};

export const listFeedback = async (req: Request, res: Response): Promise<void> => {
    const { query: { page, limit } } = req.valid as Valid<typeof listFeedbackSchemas>;
    reply.ok(res, await feedback.listFeedback(req.snwUser!.userId, page, limit), "Reports fetched");
};

export const getFeedback = async (req: Request, res: Response): Promise<void> => {
    const { params: { id } } = req.valid as Valid<typeof feedbackIdSchemas>;
    const found = await feedback.getFeedback(req.snwUser!.userId, id);
    if (!found) throw AppError.notFound(notFound("report"));
    reply.ok(res, found, "Report fetched");
};
