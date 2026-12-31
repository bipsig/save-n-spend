import { Response } from 'express';

const send = (
  res: Response,
  statusCode: number,
  success: boolean,
  message: string,
  data: unknown = null
) => {
  res.status(statusCode).json({ success, statusCode, message, data });
};

export const ok = (res: Response, data: unknown, message = 'Success') => send(res, 200, true, message, data);
export const created = (res: Response, data: unknown, message = 'Created successfully') => send(res, 201, true, message, data);
export const noContent = (res: Response, message = 'Deleted successfully') => send(res, 200, true, message, null);
