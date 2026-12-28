import type { Response } from "express";
import type { ApiOk } from "@snack-n-sweat/types";

// The success envelope (@snack-n-sweat/types `ApiOk`), the same shape as Save n Spend's.
const send = (res: Response, statusCode: number, message: string, data: unknown): void => {
    const body: ApiOk<unknown> = { success: true, statusCode, message, data };
    res.status(statusCode).json(body);
};

export const ok = (res: Response, data: unknown, message = "Success") => send(res, 200, message, data);
export const created = (res: Response, data: unknown, message = "Created successfully") => send(res, 201, message, data);
/** 204, no body. */
export const noContent = (res: Response): void => { res.status(204).end(); };
