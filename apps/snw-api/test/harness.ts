import "./env";
import { randomBytes } from "crypto";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { after, before } from "node:test";
import express from "express";
import type { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectSnwDB, isLoopbackUri, snwConnection } from "../src/config/db";
import { routeNotFound } from "../src/middleware/errorHandler";
import { authLimiter, clientErrorLimiter, refreshLimiter } from "../src/middleware/rateLimiter";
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

export const PASSWORD = "test-pass-1234";

export type TestUser = {
    id: string;
    email: string;
    password: string;
    accessToken: string;
    refreshToken: string;
    /** Sends as this user, with the latest access token (`setTokens` changes it). */
    send: Send;
    setTokens: (pair: { accessToken: string; refreshToken: string }) => void;
};

export const consentBody = { noticeVersion: 1, adult: true, agree: true } as const;

export type TestApi = {
    base: string;
    dbName: string;
    send: Send;
    /** A new user, signed up through the API. */
    user: (tag?: string, extra?: Record<string, unknown>) => Promise<TestUser>;
    /** Forgets every rate-limit hit so far. */
    resetLimits: () => void;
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
    // Loaded here, not at the top: app.ts checks the database settings on import, so they are
    // set first. Before the index build below, so every model is registered.
    const { default: app } = await import("../src/app");
    await connectSnwDB();
    await Promise.all(snwConnection.modelNames().map((n) => snwConnection.model(n).init()));

    const outer = express();
    outer.use("/snw", app);
    outer.use(routeNotFound);
    const server: Server = await new Promise((resolve) => { const s = outer.listen(0, "127.0.0.1", () => resolve(s)); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const resetLimits = () => {
        for (const key of ["127.0.0.1", "::ffff:127.0.0.1", "::1"]) { void authLimiter.resetKey(key); void refreshLimiter.resetKey(key); void clientErrorLimiter.resetKey(key); }
    };

    const user: TestApi["user"] = async (tag = "user", extra = {}) => {
        const email = `${tag}-${Date.now().toString(36)}-${randomBytes(2).toString("hex")}@example.test`;
        const reg = await client(base)("POST", "/auth/register", { email, password: PASSWORD, name: "Test Runner", timeZone: "Asia/Kolkata", consent: consentBody, ...extra });
        if (reg.status !== 201) throw new Error(`register: ${reg.status} ${reg.text.slice(0, 300)}`);
        resetLimits();
        const u: TestUser = {
            id: reg.json.data.user._id, email, password: PASSWORD,
            accessToken: reg.json.data.accessToken, refreshToken: reg.json.data.refreshToken,
            send: client(base, () => u.accessToken),
            setTokens: (pair) => { u.accessToken = pair.accessToken; u.refreshToken = pair.refreshToken; },
        };
        return u;
    };

    return {
        base, dbName, send: client(base), user, resetLimits, db: () => snwConnection.db!,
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
