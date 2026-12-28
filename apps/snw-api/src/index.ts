import "./config/env";

// What the host shim loads (`require("@snack-n-sweat/api")`, `main: dist/index.js`).
export { createSnwApp } from "./app";
export { connectSnwDB, closeSnwDB, isSnwReady } from "./config/db";
