import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";
import { createKeyHolder } from "./idempotency";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/balanceSync.test.ts

const sent: { path: string; body: unknown; key: unknown }[] = [];
fake("@/lib/api", {
  patch: async (path: string, body: unknown, opts?: { idempotencyKey?: string }) => { sent.push({ path, body, key: opts?.idempotencyKey }); return {}; },
  post: async () => ({}),
});
fake("@/store/accounts", { useAccountStore: { getState: () => ({ load: async () => {}, list: [] }), setState: () => {} } });
fake("@/store/session", { useSession: { getState: () => ({ user: null }) } });
fake("@/store/pendingDeletes", { usePendingDeletes: { getState: () => ({ keys: new Set() }) } });
fake("@/lib/money", { __esModule: true, default: (n: number) => String(n) });
const { syncAccountBalance } = require("./accounts") as typeof import("./accounts");

let n = 0;
const holder = () => createKeyHolder(() => `key-${++n}`);

test("a balance sync says whether it is a new value or a correction, and says nothing when not told (gaps row 169)", async () => {
  sent.length = 0;
  await syncAccountBalance("h1", 125_000, undefined, holder(), "value");
  await syncAccountBalance("h1", 120_000, "Typo", holder(), "correction");
  await syncAccountBalance("a1", 5_000, undefined, holder());
  assert.deepEqual(sent.map(({ path, body }) => ({ path, body })), [
    { path: "/accounts/h1/balance", body: { balance: 125_000, reason: "value" } },
    { path: "/accounts/h1/balance", body: { balance: 120_000, note: "Typo", reason: "correction" } },
    { path: "/accounts/a1/balance", body: { balance: 5_000 } },
  ]);
});

test("the key signs the body sent: a value then a correction of one figure on one holder are two keys (gaps row 169)", async () => {
  sent.length = 0;
  // Revalue and the edit sheet share one holder per account.
  const shared = holder();
  await syncAccountBalance("h1", 125_000, undefined, shared, "value");
  await syncAccountBalance("h1", 125_000, undefined, shared, "correction");
  await syncAccountBalance("h1", 125_000, undefined, shared, "value");
  const [value, correction, retry] = sent.map((s) => s.key);
  assert.equal(typeof value, "string");
  assert.notEqual(correction, value, "one key with two bodies is refused as idempotency_mismatch");
  assert.equal(retry, value, "a retry of the same body keeps its key");
});
