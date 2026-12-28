import "./config/env";
import type { Express } from "express";
import app from "./app";

// What the host shim loads (`require("@snack-n-sweat/api")`, `main: dist/index.js`).
// The shim (apps/api/src/snwHost.ts) calls createSnwApp, so it stays and returns the one app.
export const createSnwApp = (): Express => app;
export { connectSnwDB, closeSnwDB, isSnwReady } from "./config/db";
