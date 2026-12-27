import "./env";
import { test, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import path from "node:path";
import express, { type Express } from "express";
import { mountSnw, type SnwApi } from "../src/snwHost";

// Fake loaders only: no test here needs apps/snw-api built. The real app is loaded with
// SNW_ENABLED unset, as Render runs it today.
delete process.env.SNW_ENABLED;
const app = (require("../src/app") as typeof import("../src/app")).default;

const PAUSED = { success: false, statusCode: 503, code: "paused", message: "Snack n Sweat is paused. Your entries are safe", data: null, requestId: null };

const serve = async (handler: Express) => {
    const server = handler.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
};

/** status and body, without the per-request reference, so two servers' answers compare. */
const call = async (base: string, url: string, init?: RequestInit) => {
    const res = await fetch(`${base}${url}`, init);
    const text = await res.text();
    let body: unknown = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (body && typeof body === "object" && "requestId" in body && (body as { requestId: unknown }).requestId !== null) delete (body as { requestId?: unknown }).requestId;
    return { status: res.status, body };
};

const errors: unknown[][] = [];
const quiet = () => { errors.length = 0; mock.method(console, "error", (...args: unknown[]) => { errors.push(args); }); mock.method(console, "log", () => {}); };
afterEach(() => { mock.restoreAll(); delete process.env.SNW_ENABLED; });

/** A stand-in for snw-api: `createSnwApp` builds a tiny app, `connectSnwDB` is recorded. */
const fakeSnw = (overrides: Partial<SnwApi> = {}) => {
    const connect = mock.fn((_opts: { retryForever: true }) => new Promise<void>(() => {}));
    const createSnwApp = () => {
        const snw = express();
        snw.post("/echo", (req, res) => {
            let raw = "";
            req.setEncoding("utf8");
            req.on("data", (c: string) => { raw += c; });
            req.on("end", () => res.json({ raw, sawHostLogger: Boolean(res.locals.requestId) }));
        });
        snw.get("/ok", (_req, res) => { res.json({ ok: true }); });
        snw.get("/boom", () => { throw new Error("boom"); });
        snw.get("/boom-async", async () => { throw new Error("boom later"); });
        return snw;
    };
    return { api: { createSnwApp, connectSnwDB: connect, ...overrides } as SnwApi, connect };
};

const hostWith = (load: () => unknown): Express => {
    const host = express();
    mountSnw(host, load);
    // A host error handler that would show it had been reached.
    host.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(599).json({ host: true }); });
    return host;
};

test("SNW_ENABLED other than exactly \"true\": the loader is never called and /snw answers the paused stub", async () => {
    for (const value of [undefined, "", "false", "TRUE", "True", "1", "yes", " true", "true "]) {
        if (value === undefined) delete process.env.SNW_ENABLED; else process.env.SNW_ENABLED = value;
        const load = mock.fn(() => fakeSnw().api);
        const { base, close } = await serve(hostWith(load));
        try {
            for (const url of ["/snw", "/snw/health", "/snw/api/v1/meals?day=2026-01-01"]) {
                assert.deepEqual(await call(base, url), { status: 503, body: PAUSED }, `${JSON.stringify(value)} ${url}`);
            }
            assert.deepEqual(await call(base, "/snw/api/v1/meals", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }), { status: 503, body: PAUSED });
            assert.equal((await fetch(`${base}/snw/x`)).headers.get("x-powered-by"), null);
            assert.equal(load.mock.callCount(), 0, JSON.stringify(value));
        }
        finally { await close(); }
    }
});

test("the real app, switched off: nothing of snw-api is loaded and /snw is the stub", async () => {
    const loaded = Object.keys(require.cache).filter((k) => k.includes(`${path.sep}snw-api${path.sep}`) || k.includes(`${path.sep}@snack-n-sweat${path.sep}`));
    assert.deepEqual(loaded, []);
    const { base, close } = await serve(app);
    try {
        assert.deepEqual(await call(base, "/snw/health"), { status: 503, body: PAUSED });
        assert.equal((await call(base, "/health")).status, 200);
    }
    finally { await close(); }
});

test("app.ts mounts /snw before every Save n Spend middleware", () => {
    const stack = (app as unknown as { _router: { stack: { name: string; regexp: RegExp }[] } })._router.stack;
    const own = stack.filter((l) => l.name !== "query" && l.name !== "expressInit");
    assert.ok(own[0].regexp.test("/snw/health") && !own[0].regexp.test("/health"), `first layer is ${own[0].name}`);
    assert.equal(own.filter((l) => l.regexp.test("/snw/x") && !l.regexp.test("/x")).length, 1);
});

test("enabled with a loader that throws: 503 paused, logged, and Save n Spend answers exactly as before", async () => {
    process.env.SNW_ENABLED = "true";
    quiet();
    const host = express();
    host.set("trust proxy", 1);
    mountSnw(host, () => { throw Object.assign(new Error("Cannot find module '@snack-n-sweat/api'"), { code: "MODULE_NOT_FOUND" }); });
    host.use(app);
    const withShim = await serve(host);
    const plain = await serve(app);
    try {
        assert.deepEqual(await call(withShim.base, "/snw/api/v1/status"), { status: 503, body: PAUSED });
        assert.equal(errors.length, 1);
        assert.match(String(errors[0][0]), /Snack n Sweat failed to load; Save n Spend is unaffected/);
        assert.match(String((errors[0][1] as Error).message), /Cannot find module/);

        const requests: [string, RequestInit?][] = [
            ["/health"],
            ["/nope"],
            ["/api/v1/accounts"],
            ["/api/v1/accounts", { headers: { authorization: "Bearer not-a-token" } }],
            ["/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }],
            ["/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }],
            ["/api/v1/auth/login", { method: "POST", headers: { "content-type": "text/plain" }, body: "hi" }],
        ];
        for (const [url, init] of requests) {
            const a = await call(withShim.base, url, init);
            const b = await call(plain.base, url, init);
            assert.deepEqual(a, b, url);
            assert.notEqual(a.status, 503, url);
        }
    }
    finally { await withShim.close(); await plain.close(); }
});

test("enabled with createSnwApp throwing (bad settings): 503 paused, no connection started", async () => {
    process.env.SNW_ENABLED = "true";
    quiet();
    const { api, connect } = fakeSnw({ createSnwApp: () => { throw new Error("Snack n Sweat settings: SNW_JWT_SECRET is not set"); } });
    const { base, close } = await serve(hostWith(() => api));
    try {
        assert.deepEqual(await call(base, "/snw/health"), { status: 503, body: PAUSED });
        assert.equal(connect.mock.callCount(), 0);
        assert.match(String((errors[0][1] as Error).message), /SNW_JWT_SECRET/);
    }
    finally { await close(); }
});

test("enabled with a module missing either export: 503 paused", async () => {
    process.env.SNW_ENABLED = "true";
    for (const mod of [{}, null, undefined, "x", { createSnwApp: () => express() }, { connectSnwDB: async () => {} }]) {
        quiet();
        const { base, close } = await serve(hostWith(() => mod));
        try {
            assert.deepEqual(await call(base, "/snw/x"), { status: 503, body: PAUSED }, JSON.stringify(mod));
            assert.equal(errors.length, 1);
        }
        finally { await close(); mock.restoreAll(); }
    }
});

test("enabled: snw-api is mounted at /snw, Save n Spend's middleware never sees its requests, and the connection starts unawaited", async () => {
    process.env.SNW_ENABLED = "true";
    quiet();
    const { api, connect } = fakeSnw();
    const host = express();
    host.set("trust proxy", 1);
    mountSnw(host, () => api);
    host.use(app);
    await new Promise((resolve) => setImmediate(resolve));
    // connectSnwDB never resolves here; mountSnw returned anyway.
    assert.equal(connect.mock.callCount(), 1);
    assert.deepEqual(connect.mock.calls[0].arguments, [{ retryForever: true }]);
    const { base, close } = await serve(host);
    try {
        // Not valid JSON: Save n Spend's body parser would have answered 400, and its logger set a reference.
        assert.deepEqual(await call(base, "/snw/echo", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }), { status: 200, body: { raw: "{", sawHostLogger: false } });
        assert.deepEqual(await call(base, "/snw/ok"), { status: 200, body: { ok: true } });
        assert.equal((await fetch(`${base}/snw/ok`)).headers.get("x-request-id"), null);
        assert.equal((await call(base, "/health")).status, 200);
        assert.deepEqual(errors, []);
    }
    finally { await close(); }
});

test("enabled: a /snw path snw-api doesn't answer, or an error it lets out, ends in the shim, not in Save n Spend", async () => {
    process.env.SNW_ENABLED = "true";
    quiet();
    const { base, close } = await serve(hostWith(() => fakeSnw().api));
    try {
        const internal = { success: false, statusCode: 500, code: "internal", message: "Something went wrong on our side. Please try again", data: null, requestId: null };
        assert.deepEqual(await call(base, "/snw/boom"), { status: 500, body: internal });
        assert.deepEqual(await call(base, "/snw/boom-async"), { status: 500, body: internal });
        assert.deepEqual(await call(base, "/snw/missing"), { status: 404, body: { success: false, statusCode: 404, code: "route_not_found", message: "This part of the app needs an update", data: null, requestId: null } });
        assert.deepEqual(await call(base, "/snw/ok"), { status: 200, body: { ok: true } });
        assert.deepEqual(errors.map((e) => (e[1] as Error).message), ["boom", "boom later"]);
    }
    finally { await close(); }
});

test("enabled: connectSnwDB rejecting or throwing is logged, never an unhandled rejection", async () => {
    process.env.SNW_ENABLED = "true";
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);
    try {
        for (const connectSnwDB of [async () => { throw new Error("rejected"); }, () => { throw new Error("thrown"); }]) {
            quiet();
            const host = express();
            assert.doesNotThrow(() => mountSnw(host, () => fakeSnw({ connectSnwDB: connectSnwDB as SnwApi["connectSnwDB"] }).api));
            await new Promise((resolve) => setImmediate(resolve));
            assert.match(String(errors[0]?.[0]), /Snack n Sweat database connection stopped/);
            const { base, close } = await serve(host);
            try { assert.deepEqual(await call(base, "/snw/ok"), { status: 200, body: { ok: true } }); }
            finally { await close(); mock.restoreAll(); }
        }
        assert.deepEqual(unhandled, []);
    }
    finally { process.off("unhandledRejection", onUnhandled); }
});
