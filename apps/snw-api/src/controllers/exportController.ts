import type { Request, Response } from "express";
import { Types } from "mongoose";
import type { Valid } from "../middleware/validate";
import { exportSchemas } from "../schemas/exportSchema";
import { writeCsvExport, writeJsonExport } from "../services/exportService";
import { userZone } from "../utils/userZone";
import { dayKeyInZone } from "../utils/timezone";

/** GET /export?format=json|csv: a file, not the envelope. */
export const getExport = async (req: Request, res: Response): Promise<void> => {
    const { query } = req.valid as Valid<typeof exportSchemas>;
    const userId = new Types.ObjectId(req.snwUser!.userId);
    const day = dayKeyInZone(new Date(), await userZone(req));
    const csv = query.format === "csv";
    res.status(200);
    res.setHeader("Content-Type", csv ? "text/csv; charset=utf-8" : "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="snack-n-sweat-${day}.${csv ? "csv" : "json"}"`);
    res.setHeader("Cache-Control", "no-store");
    // userZone has already refused a user who is gone; a writer's false is only that race, and ends the file.
    if (csv) await writeCsvExport(userId, res);
    else await writeJsonExport(userId, res);
    res.end();
};
