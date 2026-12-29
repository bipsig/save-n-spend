import "express-async-errors";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { assertSnwEnv } from "./config/env";
import { assertSnwDbConfig, isSnwReady } from "./config/db";
import apiRouter from "./routes/router";
import { errorHandler, routeNotFound } from "./middleware/errorHandler";
import { requireJsonBody } from "./middleware/requireJsonBody";
import { requestLogger } from "./middleware/requestLogger";

// Snack n Sweat's Express app, without a port or a database. Mounted at `/snw` by the
// standalone server (server.ts) and by Save n Spend's host shim, so its routes are
// `/snw/health` and `/snw/api/v1/...` either way.
//
// It has its own middleware and its own error handler and 404: a `/snw` request never reaches
// the host's, and the host's never reach these. `trust proxy` is not set here: a mounted app
// inherits the host's, and server.ts sets it for the standalone case.

// Throws on import when the settings are unusable (secret, database name or address); the host
// loads this inside a try/catch and mounts its 503 stub instead.
assertSnwEnv();
assertSnwDbConfig();

const app = express();

app.use(cors({ exposedHeaders: ["X-Request-Id", "Idempotent-Replayed", "ETag"] }));
app.use(helmet());
app.use(requestLogger);
// 1 MB everywhere but a restore, whose body is a whole export: a heavy year is about 1 MB, so
// 10 MB is about eight. One parser per request, so neither reads the body after the other.
const RESTORE_PATH = "/api/v1/restore";
const json = express.json({ limit: "1mb" });
const restoreJson = express.json({ limit: "10mb" });
app.use((req, res, next) => (req.path === RESTORE_PATH ? restoreJson : json)(req, res, next));
app.use(requireJsonBody);

// Answers as soon as the app is mounted, whether or not the database is open yet: the wake
// gate in the app polls it, and the gate on /api says "paused" until the database is ready.
app.get("/health", (_req, res) => { res.json({ ok: true, db: isSnwReady() ? "connected" : "connecting" }); });
app.use("/api", apiRouter);

app.use(routeNotFound);
app.use(errorHandler);

export default app;
