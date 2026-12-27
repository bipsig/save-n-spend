import type { ErrorRequestHandler, Express, RequestHandler, Response } from 'express';

// Snack n Sweat (apps/snw-api) is a separate app that shares this process for now. This file is
// the only place Save n Spend reaches it, and only by package name at run time: no import, not
// even a type, so apps/api compiles and runs with snw-api unbuilt. Mounted before Save n Spend's
// own middleware, so neither app's logger, body parser or error handler sees the other's requests.

/** The two exports called here, as apps/snw-api/src/index.ts declares them. */
export interface SnwApi {
  createSnwApp: () => Express;
  connectSnwDB: (opts: { retryForever: true }) => Promise<void>;
}

// Snack n Sweat's error shape (its contract.ts `ApiErrorBody`), written out because it can't be
// imported. Helmet runs after this mount, so the header it would drop is dropped here.
const snwError = (res: Response, statusCode: number, code: string, message: string): void => {
  res.removeHeader('X-Powered-By');
  res.status(statusCode).json({ success: false, statusCode, code, message, data: null, requestId: null });
};

const paused: RequestHandler = (_req, res) => snwError(res, 503, 'paused', 'Snack n Sweat is paused. Your entries are safe');

// Behind snw-api, so a /snw request it doesn't answer, or an error it lets out, stops here.
const notFound: RequestHandler = (_req, res) => snwError(res, 404, 'route_not_found', 'This part of the app needs an update');
const failed: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  console.error('Snack n Sweat let an error out', err);
  snwError(res, 500, 'internal', 'Something went wrong on our side. Please try again');
};

/**
 * `SNW_ENABLED=true` (exactly) mounts snw-api at /snw and starts its database connection without
 * waiting for it. Anything else, or snw-api failing to load or to build its app, mounts the 503
 * `paused` stub and Save n Spend boots as usual.
 */
export const mountSnw = (app: Express, load: () => unknown = () => require('@snack-n-sweat/api')): void => {
  if (process.env.SNW_ENABLED !== 'true') { app.use('/snw', paused); return; }
  try {
    const snw = load() as Partial<SnwApi> | null | undefined;
    if (typeof snw?.createSnwApp !== 'function' || typeof snw.connectSnwDB !== 'function') throw new Error('@snack-n-sweat/api does not export createSnwApp and connectSnwDB');
    app.use('/snw', snw.createSnwApp(), notFound, failed);
    const { connectSnwDB } = snw;
    Promise.resolve().then(() => connectSnwDB({ retryForever: true })).catch((err: unknown) => console.error('Snack n Sweat database connection stopped', err));
    console.log('Snack n Sweat mounted at /snw');
  } catch (err) {
    console.error('Snack n Sweat failed to load; Save n Spend is unaffected', err);
    app.use('/snw', paused);
  }
};
