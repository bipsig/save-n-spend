import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";

const keychain = new Map<string, string>();
fake("expo-secure-store", {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
  deleteItemAsync: async (k: string) => void keychain.delete(k),
});
const files = new Map<string, string>();
fake("expo-file-system/legacy", {
  documentDirectory: "/docs/",
  getInfoAsync: async (p: string) => ({ exists: files.has(p) || [...files.keys()].some((k) => k.startsWith(p)) }),
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async (p: string) => files.get(p) ?? "",
  writeAsStringAsync: async (p: string, v: string) => void files.set(p, v),
  deleteAsync: async (p: string) => {
    for (const k of [...files.keys()]) if (k.startsWith(p)) files.delete(k);
  },
});
fake("expo-constants", { default: { expoConfig: {} } });

const { request, get, post, tokenOwner } = require("@/lib/api/client") as typeof import("@/lib/api/client");
const { resolveBaseUrl } = require("@/lib/api/base") as typeof import("@/lib/api/base");
const { useSession } = require("@/store/session") as typeof import("@/store/session");
const { useConnectivity } = require("@/store/connectivity") as typeof import("@/store/connectivity");

// A JWT-shaped token whose payload names the user; the client never checks the signature.
const jwt = (sub: string, n: number) => `h.${Buffer.from(JSON.stringify({ sub, n })).toString("base64url")}.s`;
const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ success: true, statusCode: status, message: "OK", data }), { status });
const fail = (status: number, code: string, message = "No.") =>
  new Response(JSON.stringify({ success: false, statusCode: status, code, message, data: null, requestId: "R1" }), { status });

type Call = { url: string; method: string; auth: string | null; body: unknown };
let calls: Call[] = [];
let answer: (call: Call) => Response | Promise<Response>;

beforeEach(async () => {
  calls = [];
  files.clear();
  await useSession.getState().signIn({ accessToken: jwt("u1", 1), refreshToken: "r1", user: { _id: "u1" } as never, consentCurrent: true });
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const call = { url, method: init.method ?? "GET", auth: headers.Authorization ?? null, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
});
afterEach(() => useConnectivity.getState().reportOnline());

test("a reply is unwrapped from the envelope and the access token is sent", async () => {
  answer = () => ok({ available: true, currentNotice: 1 });
  assert.deepEqual(await get("/status"), { available: true, currentNotice: 1 });
  assert.equal(calls[0].url, "http://localhost:7020/snw/api/v1/status");
  assert.equal(calls[0].auth, `Bearer ${jwt("u1", 1)}`);
});

test("an expired access token is refreshed once for two requests, then both are sent again", async () => {
  answer = (call) => {
    if (call.url.endsWith("/auth/refresh")) return ok({ accessToken: jwt("u1", 2), refreshToken: "r2" });
    return call.auth === `Bearer ${jwt("u1", 2)}` ? ok({ path: call.url }) : fail(401, "unauthenticated");
  };
  const [a, b] = await Promise.all([get<{ path: string }>("/day"), get<{ path: string }>("/me")]);
  assert.match(a.path, /\/day$/);
  assert.match(b.path, /\/me$/);
  const refreshes = calls.filter((c) => c.url.endsWith("/auth/refresh"));
  assert.equal(refreshes.length, 1);
  assert.deepEqual(refreshes[0].body, { refreshToken: "r1" });
  assert.equal(useSession.getState().tokens?.refreshToken, "r2");
  assert.equal(keychain.get("snw.refreshToken"), "r2");
});

test("a refused refresh signs out and the request fails as unauthenticated", async () => {
  answer = (call) => (call.url.endsWith("/auth/refresh") ? fail(401, "unauthenticated") : fail(401, "unauthenticated"));
  await assert.rejects(get("/day"), (err: { status: number; code: string }) => err.status === 401 && err.code === "unauthenticated");
  assert.equal(useSession.getState().status, "guest");
  assert.equal(keychain.has("snw.accessToken"), false);
});

test("an auth route's 401 is not refreshed (wrong password at sign-in)", async () => {
  answer = () => fail(401, "invalid_credentials", "Wrong email or password");
  await assert.rejects(post("/auth/login", { email: "a@example.com", password: "x" }), /Wrong email or password/);
  assert.equal(calls.length, 1);
  assert.equal(useSession.getState().status, "authed");
});

test("offline, a read answers with its saved copy and a write fails as offline", async () => {
  answer = () => ok({ date: "2026-12-28" });
  const fresh = await request("GET", "/day?date=2026-12-28");
  assert.equal(fresh.fromCache, false);
  await new Promise((r) => setTimeout(r, 5));

  answer = () => {
    throw new TypeError("Network request failed");
  };
  const saved = await request<{ date: string }>("GET", "/day?date=2026-12-28");
  assert.equal(saved.fromCache, true);
  assert.equal(saved.data.date, "2026-12-28");
  assert.equal(useConnectivity.getState().offline, true);
  await assert.rejects(post("/meals", {}), (err: { status: number; code: string }) => err.status === 0 && err.code === "offline");
});

test("a saved copy is only read back for the user it was fetched for", async () => {
  answer = () => ok({ who: "u1" });
  await get("/me");
  await new Promise((r) => setTimeout(r, 5));
  await useSession.getState().setTokens({ accessToken: jwt("u2", 1), refreshToken: "r9" });
  answer = () => {
    throw new TypeError("Network request failed");
  };
  await assert.rejects(get("/me"), /Can't reach Snack n Sweat/);
});

test("503 paused sets the paused flag and a read shows its saved copy; a good reply clears it", async () => {
  answer = () => ok({ n: 1 });
  await get("/day");
  await new Promise((r) => setTimeout(r, 5));
  answer = () => fail(503, "paused", "Snack n Sweat is paused.");
  assert.deepEqual(await get("/day"), { n: 1 });
  assert.equal(useConnectivity.getState().paused, true);
  await assert.rejects(post("/meals", {}), (err: { paused: boolean }) => err.paused);
  answer = () => ok({ n: 2 });
  await get("/day");
  assert.equal(useConnectivity.getState().paused, false);
});

test("a 204 reads as null and an Idempotency-Key is sent when given", async () => {
  let seen: Record<string, string> = {};
  globalThis.fetch = (async (_url: string, init: RequestInit = {}) => {
    seen = init.headers as Record<string, string>;
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  assert.equal(await post("/auth/logout", { refreshToken: "r1" }, { idempotencyKey: "k1" }), null);
  assert.equal(seen["Idempotency-Key"], "k1");
});

test("a write marks reads stale, except signing out and deleting the account", async () => {
  const { setOnWrite } = require("@/lib/api/client") as typeof import("@/lib/api/client");
  const seen: string[] = [];
  setOnWrite((path) => seen.push(path));
  answer = () => ok({ meal: {} }, 201);
  await post("/meals", {});
  answer = () => new Response(null, { status: 204 });
  await request("DELETE", "/me", { password: "pw" });
  answer = () => new Response(null, { status: 204 });
  await post("/auth/logout", { refreshToken: "r1" });
  assert.deepEqual(seen, ["/meals"]);
  setOnWrite(() => {});
});

test("tokenOwner reads the token's sub, and nothing from a malformed token", () => {
  assert.equal(tokenOwner(jwt("abc", 1)), "abc");
  assert.equal(tokenOwner("not-a-token"), null);
  assert.equal(tokenOwner(null), null);
});

test("the base URL: an explicit one wins; otherwise Metro's host on the dev port", () => {
  assert.equal(resolveBaseUrl("https://example.com/snw/api/v1/", undefined), "https://example.com/snw/api/v1");
  assert.equal(resolveBaseUrl(undefined, "192.168.1.5:8082"), "http://192.168.1.5:7020/snw/api/v1");
  assert.equal(resolveBaseUrl(undefined, undefined), "http://localhost:7020/snw/api/v1");
});

test("change password is the auth route that refreshes an expired token", async () => {
  answer = (call) => {
    if (call.url.endsWith("/auth/refresh")) return ok({ accessToken: jwt("u1", 2), refreshToken: "r2" });
    return call.auth === `Bearer ${jwt("u1", 2)}` ? ok({ accessToken: jwt("u1", 3), refreshToken: "r3" }) : fail(401, "unauthenticated");
  };
  const pair = await post<{ refreshToken: string }>("/auth/change-password", { currentPassword: "a-pass-123", newPassword: "b-pass-456" });
  assert.equal(pair.refreshToken, "r3");
  assert.equal(calls.filter((c) => c.url.endsWith("/auth/refresh")).length, 1);
});

test("a raw reply (the export file) comes back as its text and is never saved for offline", async () => {
  const saved = files.size;
  answer = () => new Response("meals\nday,kcal\n", { status: 200, headers: { "Content-Disposition": 'attachment; filename="snack-n-sweat-2026-12-28.csv"' } });
  const reply = await request<string>("GET", "/export?format=csv", undefined, { cache: false, raw: true });
  assert.equal(reply.data, "meals\nday,kcal\n");
  assert.equal(reply.headers?.get("Content-Disposition"), 'attachment; filename="snack-n-sweat-2026-12-28.csv"');
  assert.equal(files.size, saved);
});
