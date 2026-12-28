import "./config/env";
import express from "express";
import { createSnwApp } from "./app";
import { connectSnwDB } from "./config/db";
import { routeNotFound } from "./middleware/errorHandler";

// The standalone entry: Snack n Sweat on its own port, mounted at /snw like the host does, so
// moving it to its own server later changes only the host name.

const PORT = Number(process.env.SNW_PORT) || 7020;

// Loopback unless deployed: a dev server is for the machine it runs on.
const HOST = process.env.HOST || (process.env.NODE_ENV === "production" || process.env.RENDER ? "0.0.0.0" : "127.0.0.1");

const server = express();
server.set("trust proxy", 1);
server.use("/snw", createSnwApp());
server.use(routeNotFound);

// Listen first, then connect (never rejects; retries until the database answers).
server.listen(PORT, HOST, () => {
    console.log(`Snack n Sweat has started on ${HOST}:${PORT}`);
});
void connectSnwDB({ retryForever: true });
