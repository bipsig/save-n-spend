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
  getInfoAsync: async (p: string) => ({ exists: files.has(p) }),
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async (p: string) => {
    if (!files.has(p)) throw new Error("missing");
    return files.get(p)!;
  },
  writeAsStringAsync: async (p: string, v: string) => void files.set(p, v),
  deleteAsync: async (p: string) => {
    for (const k of [...files.keys()]) if (k.startsWith(p)) files.delete(k);
  },
});
fake("expo-constants", { __esModule: true, default: { expoConfig: { version: "0.1.1", ios: { buildNumber: "2" } } } });

const { get, put } = require("@/lib/api/client") as typeof import("@/lib/api/client");
const { useSession } = require("@/store/session") as typeof import("@/store/session");
const { useRequestLog, REQUEST_LOG_MAX } = require("@/store/requestLog") as typeof import("@/store/requestLog");
const { useConnectivity } = require("@/store/connectivity") as typeof import("@/store/connectivity");
afterEach(() => useConnectivity.getState().reportOnline());

const jwt = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.s`;
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, statusCode: 200, message: "OK", data }), { status: 200 });
const fail = (status: number, code: string, message: string) =>
  new Response(JSON.stringify({ success: false, statusCode: status, code, message, data: null, requestId: "R1" }), { status });

let sent: Record<string, string>[] = [];
let answer: () => Response | Promise<Response>;

beforeEach(async () => {
  sent = [];
  useRequestLog.getState().clear();
  await useSession.getState().signIn({ accessToken: jwt("u1"), refreshToken: "r1", user: { _id: "u1" } as never, consentCurrent: true });
  globalThis.fetch = (async (_url: string, init: RequestInit = {}) => {
    sent.push((init.headers ?? {}) as Record<string, string>);
    return answer();
  }) as typeof fetch;
});

test("each call sends its Ref and the app version, and the phone logs it under that Ref", async () => {
  answer = () => ok({ weight: {} });
  await put("/weights/2026-12-28", { weightG: 72_000 });
  const [entry] = useRequestLog.getState().entries;
  assert.match(sent[0]["X-Request-Id"], /^[2-9A-HJKMNP-Z]{6}$/);
  assert.equal(sent[0]["X-App-Version"], "0.1.1");
  assert.equal(entry.requestId, sent[0]["X-Request-Id"]);
  assert.deepEqual([entry.method, entry.route, entry.status, entry.message], ["PUT", "/weights/:day", 200, undefined]);
  assert.ok(!JSON.stringify(entry).includes("72000"), "no body in the log");
});

test("a refusal keeps the server's message; no answer is status 0", async () => {
  answer = () => fail(400, "invalid_input", "A weight must be between 20 and 400 kg");
  await assert.rejects(put("/weights/2026-12-28", { weightG: 1 }));
  answer = () => Promise.reject(new TypeError("Network request failed"));
  await assert.rejects(put("/water/2026-12-28", { glasses: 3 }));
  const [offline, refused] = useRequestLog.getState().entries;
  assert.deepEqual([refused.status, refused.message], [400, "A weight must be between 20 and 400 kg"]);
  assert.deepEqual([offline.status, offline.route, offline.message], [0, "/water/:day", "No response"]);
});

test("keeps the newest 50, saves them to a file, and signing out empties it", async () => {
  answer = () => ok({});
  for (let i = 0; i < REQUEST_LOG_MAX + 5; i++) await get("/day");
  assert.equal(useRequestLog.getState().entries.length, REQUEST_LOG_MAX);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(JSON.parse(files.get("/docs/snw-request-log.json") ?? "[]").length, REQUEST_LOG_MAX);
  await useSession.getState().signOut();
  assert.equal(useRequestLog.getState().entries.length, 0);
  assert.equal(files.has("/docs/snw-request-log.json"), false);
});
