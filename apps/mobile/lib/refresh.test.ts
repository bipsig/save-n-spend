import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fake, memoryFileSystem, relaunch } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/refresh.test.ts
//
// Refresh sessions (gaps row 249) with the real session store, API client and offline cache:
// only fetch, the disk and SecureStore are faked.

const USER = "65a1b2c3d4e5f60718293a41";
const jwt = (n: number) => `e30.${Buffer.from(JSON.stringify({ userId: USER, n })).toString("base64url")}.sig`;
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: "OK", data }), { status: 200 });
const fail = (status: number, code = "unauthenticated") =>
  new Response(JSON.stringify({ success: false, statusCode: status, code, message: "Your session has ended. Please sign in again", data: null }), { status });

type Call = { path: string; method: string; auth: string | null; body: unknown };
let calls: Call[];
let answer: (call: Call) => Response | Promise<Response>;
let keychain: Map<string, string>;

const launch = async (saved: Record<string, string>) => {
  calls = [];
  keychain = new Map(Object.entries(saved));
  fake("expo-file-system/legacy", memoryFileSystem().api);
  fake("expo-constants", { __esModule: true, default: { expoConfig: { version: "2.9.1" } } });
  fake("expo-secure-store", {
    getItemAsync: async (k: string) => keychain.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { keychain.set(k, v); },
    deleteItemAsync: async (k: string) => { keychain.delete(k); },
  });
  fake("react-native", { AppState: { addEventListener: () => ({ remove: () => {} }) } });
  fake("@/store/requestLog", { useRequestLog: { getState: () => ({ add: () => {} }) } });
  relaunch();
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const call = { path: url.replace(/^.*\/api\/v1/, ""), method: init.method ?? "GET", auth: headers.Authorization ?? null, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  const app = {
    api: require("./api") as typeof import("./api"),
    cache: require("./offlineCache") as typeof import("./offlineCache"),
    session: (require("../store/session") as typeof import("../store/session")).useSession,
  };
  await app.session.getState().hydrate();
  return app;
};

const signedIn = { "sns.accessToken": jwt(1), "sns.refreshToken": "r1" };
const refreshes = () => calls.filter((c) => c.path === "/auth/refresh");
/** The 401 path signs out without waiting; let it finish. */
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

beforeEach(() => {
  answer = () => ok(null);
});

test("hydrate reads both tokens; sign-out clears both", async () => {
  const app = await launch(signedIn);
  assert.equal(app.session.getState().token, jwt(1));
  assert.equal(app.session.getState().refreshToken, "r1");
  await app.session.getState().signOut();
  assert.equal(keychain.size, 0);
  assert.equal(app.session.getState().refreshToken, null);
});

test("an expired access token is refreshed once for parallel requests, then each is sent again", async () => {
  const app = await launch(signedIn);
  answer = (c) => {
    if (c.path === "/auth/refresh") return ok({ accessToken: jwt(2), refreshToken: "r2", expiresIn: 3600 });
    return c.auth === `Bearer ${jwt(2)}` ? ok({ path: c.path }) : fail(401);
  };
  const got = await Promise.all(["/accounts", "/categories", "/auth/me"].map((p) => app.api.get<{ path: string }>(p)));
  assert.deepEqual(got.map((g) => g.path), ["/accounts", "/categories", "/auth/me"]);
  assert.equal(refreshes().length, 1);
  assert.deepEqual(refreshes()[0].body, { refreshToken: "r1" });
  assert.equal(refreshes()[0].auth, null, "the refresh sends no access token");
  assert.equal(keychain.get("sns.accessToken"), jwt(2));
  assert.equal(keychain.get("sns.refreshToken"), "r2");
  assert.equal(app.session.getState().status, "loading", "still signed in");
});

test("a refused refresh signs out and the request fails as a 401", async () => {
  const app = await launch(signedIn);
  answer = () => fail(401);
  await assert.rejects(app.api.get("/accounts"), (err: { status: number }) => err.status === 401);
  await settle();
  assert.equal(app.session.getState().status, "guest");
  assert.equal(keychain.has("sns.accessToken") || keychain.has("sns.refreshToken"), false);
  assert.equal(refreshes().length, 1);
});

test("a refresh with no answer keeps the session and serves the saved copy", async () => {
  const app = await launch(signedIn);
  await app.cache.write("/accounts", [{ _id: "a1" }], USER);
  answer = (c) => (c.path === "/auth/refresh" ? Promise.reject(new TypeError("Network request failed")) : fail(401));
  const got = await app.api.getFetched("/accounts");
  assert.equal(got.fromCache, true);
  assert.deepEqual(got.data, [{ _id: "a1" }]);
  assert.equal(app.session.getState().token, jwt(1));
  assert.equal(keychain.get("sns.refreshToken"), "r1");
});

test("a refresh the server can't answer (503, 429) keeps the session", async () => {
  for (const status of [503, 429]) {
    const app = await launch(signedIn);
    answer = (c) => (c.path === "/auth/refresh" ? fail(status, status === 429 ? "rate_limited" : "unavailable") : fail(401));
    await assert.rejects(app.api.get("/accounts"), (err: { status: number }) => err.status === status);
    await settle();
    assert.equal(app.session.getState().token, jwt(1), `${status} signed out`);
    assert.equal(keychain.get("sns.refreshToken"), "r1");
  }
});

test("a 401 from sign-in itself never refreshes", async () => {
  const app = await launch(signedIn);
  answer = () => fail(401, "invalid_credentials");
  await assert.rejects(app.api.post("/auth/login", { email: "a@example.test", password: "x", session: true }));
  assert.equal(refreshes().length, 0);
  assert.equal(app.session.getState().token, jwt(1));
});

test("a 7-day token with no refresh token: a 401 signs out as before, with no refresh", async () => {
  const app = await launch({ "sns.accessToken": jwt(1) });
  answer = () => fail(401);
  await assert.rejects(app.api.get("/accounts"));
  assert.equal(refreshes().length, 0);
  await settle();
  assert.equal(app.session.getState().status, "guest");
});

test("a 7-day token moves to a refresh session once; no answer leaves it for next time", async () => {
  const offline = await launch({ "sns.accessToken": jwt(1) });
  answer = () => Promise.reject(new TypeError("Network request failed"));
  await offline.api.moveToSession();
  assert.equal(offline.session.getState().token, jwt(1));
  assert.equal(keychain.has("sns.refreshToken"), false);

  const app = await launch({ "sns.accessToken": jwt(1) });
  answer = (c) => (c.path === "/auth/session" ? ok({ accessToken: jwt(2), refreshToken: "r1", expiresIn: 3600 }) : ok(null));
  await Promise.all([app.api.moveToSession(), app.api.moveToSession()]);
  const moves = calls.filter((c) => c.path === "/auth/session");
  assert.equal(moves.length, 1);
  assert.equal(moves[0].auth, `Bearer ${jwt(1)}`);
  assert.equal(keychain.get("sns.accessToken"), jwt(2));
  assert.equal(keychain.get("sns.refreshToken"), "r1");
  await app.api.moveToSession();
  assert.equal(calls.filter((c) => c.path === "/auth/session").length, 1, "a session isn't moved again");
});

test("a 409 from moving a 7-day token (already moved) keeps it and stays signed in", async () => {
  const app = await launch({ "sns.accessToken": jwt(1) });
  answer = (c) => (c.path === "/auth/session" ? fail(409, "conflict") : ok([]));
  await app.api.moveToSession();
  await settle();
  assert.notEqual(app.session.getState().status, "guest");
  assert.equal(app.session.getState().token, jwt(1));
  assert.equal(keychain.get("sns.accessToken"), jwt(1));
  assert.equal(keychain.has("sns.refreshToken"), false);
  await app.api.get("/accounts");
  assert.equal(calls.at(-1)!.auth, `Bearer ${jwt(1)}`, "the 7-day token carries on");
});

test("a password change keeps the refresh token", async () => {
  const app = await launch(signedIn);
  await app.session.getState().signIn(jwt(3));
  assert.equal(keychain.get("sns.accessToken"), jwt(3));
  assert.equal(keychain.get("sns.refreshToken"), "r1");
});
