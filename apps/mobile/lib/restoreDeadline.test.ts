import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fake, memoryFileSystem } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/restoreDeadline.test.ts
//
// The C1 check's S1: a slow restore past 30 s was given up on after the server had committed it,
// and the app then kept the data from before. The real lib/api.ts, lib/reach.ts and lib/backup.ts,
// with a fetch that never settles and ignores any abort.

const TOKEN = `e30.${Buffer.from(JSON.stringify({ userId: "65a1b2c3d4e5f60718293a41" })).toString("base64url")}.sig`;
fake("expo-file-system/legacy", memoryFileSystem().api);
fake("expo-constants", { __esModule: true, default: { expoConfig: { version: "2.9.1" } } });
fake("expo-document-picker", { getDocumentAsync: async () => ({ canceled: true }) });
fake("expo-sharing", { isAvailableAsync: async () => false, shareAsync: async () => {} });
fake("@/lib/export", { dayStamp: () => "2026-12-31", shareFile: async () => {} });
fake("@/store/session", { useSession: { getState: () => ({ token: TOKEN, refreshToken: null, signOut: async () => {} }) } });
fake("@/store/connectivity", { useConnectivity: { getState: () => ({ reportOnline: () => {}, reportOffline: () => {} }) } });
fake("@/store/requestLog", { useRequestLog: { getState: () => ({ add: () => {} }) } });

const backup = require("./backup") as typeof import("./backup");
const { REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } = require("./reach") as typeof import("./reach");

/** A server that takes the upload and never answers. */
globalThis.fetch = (() => new Promise<Response>(() => {})) as typeof fetch;

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
const payload = { version: 1, exportedAt: "2026-12-31T00:00:00.000Z" } as never;

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

test("a restore still uploading at 30 s is waited for, up to the upload deadline", async () => {
  let settled = false;
  const restore = backup.restoreBackup(payload).finally(() => { settled = true; });
  restore.catch(() => {});
  await flush();
  mock.timers.tick(REQUEST_TIMEOUT_MS + 1);
  await flush();
  assert.equal(settled, false, "not given up on at the ordinary deadline");
  mock.timers.tick(UPLOAD_TIMEOUT_MS - REQUEST_TIMEOUT_MS);
  await flush();
  assert.equal(settled, true);
  await assert.rejects(restore, { status: 0 });
});

test("a restore with no answer reloads the session anyway and says the outcome is unknown", async () => {
  const reloads: unknown[] = [];
  const outcome = backup.restoreAndReload(payload, async (user) => { reloads.push(user); });
  await flush();
  mock.timers.tick(UPLOAD_TIMEOUT_MS);
  await flush();
  assert.equal(await outcome, "unknown");
  assert.deepEqual(reloads, [null]);
  assert.doesNotMatch(backup.RESTORE_UNKNOWN_MESSAGE, /fail|couldn't/i);
});
