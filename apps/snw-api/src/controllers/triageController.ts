import type { Request, Response } from "express";
import type { Valid } from "../middleware/validate";
import { triageFixedSchemas, triageIdSchemas, triageListSchemas, triageUpdateSchemas } from "../schemas/triageSchema";
import * as triage from "../services/triageService";
import { AppError } from "../utils/AppError";
import { notFound } from "../utils/messages";
import * as reply from "../utils/response";

export const listTriage = async (req: Request, res: Response): Promise<void> => {
    const { query: { status, kind, page, limit } } = req.valid as Valid<typeof triageListSchemas>;
    reply.ok(res, await triage.listTriage(status, kind, page, limit), "Reports fetched");
};

export const getTriage = async (req: Request, res: Response): Promise<void> => {
    const { params: { id } } = req.valid as Valid<typeof triageIdSchemas>;
    const found = await triage.getTriage(id);
    if (!found) throw AppError.notFound(notFound("report"));
    reply.ok(res, found, "Report fetched");
};

export const updateTriage = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, body } = req.valid as Valid<typeof triageUpdateSchemas>;
    const updated = await triage.updateTriage(id, body);
    if (!updated) throw AppError.notFound(notFound("report"));
    reply.ok(res, updated, "Report updated");
};

export const markFixed = async (req: Request, res: Response): Promise<void> => {
    const { body: { ids, fixedIn } } = req.valid as Valid<typeof triageFixedSchemas>;
    reply.ok(res, await triage.markFixed(ids, fixedIn), "Reports marked fixed");
};
