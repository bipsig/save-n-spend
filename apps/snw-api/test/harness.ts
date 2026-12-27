import "./env";
import { randomBytes } from "crypto";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { after, before } from "node:test";
import express from "express";
import type { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { createSnwApp } from "../src/app";
import { connectSnwDB, isLoopbackUri, snwConnection } from "../src/config/db";
import { routeNotFound } from "../src/middleware/errorHandler";
import { URI_ENV, startReplSet } from "./mongo";

export type Reply = { status: number; headers: Headers; text: string; json: any };
export type Send = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Reply>;

/** Sends to `/snw/api/v1<path>` (or `/snw<path>` when the path starts with `/health`). */
export const client = (base: string, token: () => string | null = () => null): Send => async (method, path, body, headers = {}) => {
    const url = path.startsWith("/health") ? `${base}/snw${path}` : path.startsWith("/snw") ? `${base}${path}` : `${base}/snw/api/v1${path}`;
    const t = token();
    const res = await fetch(url, {
        method,
        headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}), ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, headers: res.headers, text, json };
};

export type TestApi = {
    base: string;
    dbName: string;
    send: Send;
    /** The raw database, for a test that must read or set up a state no route can (say why in the test). */
    db: () => NonNullable<typeof snwConnection.db>;
    stop: () => Promise<void>;
};

let ownReplSet: MongoMemoryReplSet | undefined;

const mongoUri = async (): Promise<string> => {
    let uri = process.env[URI_ENV];
    if (!uri) {
        ownReplSet = await startReplSet();
        uri = ownReplSet.getUri();
        process.env[URI_ENV] = uri;
    }
    if (!isLoopbackUri(uri)) throw new Error("Refusing a non-local database: tests only use the in-memory one");
    return uri;
};

/**
 * The app mounted at /snw on a free 127.0.0.1 port, against a fresh `snack-n-sweat-test-*`
 * database on the in-memory replica set, every index built. `stop()` drops that database.
 */
export const startTestApi = async (): Promise<TestApi> => {
    process.env.SNW_MONGO_URI = await mongoUri();
    const dbName = `snack-n-sweat-test-${process.pid}-${randomBytes(3).toString("hex")}`;
    process.env.SNW_DB_NAME = dbName;
    await connectSnwDB();
    await Promise.all(snwConnection.modelNames().map((n) => snwConnection.model(n).init()));

    const outer = express();
    outer.use("/snw", createSnwApp());
    outer.use(routeNotFound);
    const server: Server = await new Promise((resolve) => { const s = outer.listen(0, "127.0.0.1", () => resolve(s)); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    return {
        base, dbName, send: client(base), db: () => snwConnection.db!,
        stop: async () => {
            await new Promise<void>((resolve) => server.close(() => resolve()));
            server.closeAllConnections?.();
            await snwConnection.dropDatabase().catch(() => undefined);
            await snwConnection.close();
            await ownReplSet?.stop();
        },
    };
};

/**
 * The usual setup for an HTTP test file: started before the first test, stopped after the last.
 * A file's own `before` must start with `await api.ready()`.
 */
export const useTestApi = (): TestApi & { ready: () => Promise<TestApi> } => {
    let api: TestApi | undefined;
    let starting: Promise<TestApi> | undefined;
    const ready = () => (starting ??= startTestApi().then((a) => (api = a)));
    const started = () => { if (!api) throw new Error("useTestApi: await api.ready() in your before hook"); return api; };
    before(async () => { await ready(); });
    after(async () => { await api?.stop(); });
    return new Proxy({} as TestApi & { ready: typeof ready }, { get: (_, k) => (k === "ready" ? ready : started()[k as keyof TestApi]) });
};
