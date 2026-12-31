import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/balanceSync.test.ts

const sent: { path: string; body: unknown }[] = [];
fake("@/lib/api", { patch: async (path: string, body: unknown) => { sent.push({ path, body }); return {}; }, post: async () => ({}) });
fake("@/store/accounts", { useAccountStore: { getState: () => ({ load: async () => {}, list: [] }), setState: () => {} } });
fake("@/store/session", { useSession: { getState: () => ({ user: null }) } });
fake("@/store/pendingDeletes", { usePendingDeletes: { getState: () => ({ keys: new Set() }) } });
fake("@/lib/money", { __esModule: true, default: (n: number) => String(n) });
const { syncAccountBalance } = require("./accounts") as typeof import("./accounts");

test("a balance sync says whether it is a new value or a correction, and says nothing when not told (gaps row 169)", async () => {
  await syncAccountBalance("h1", 125_000, undefined, undefined, "value");
  await syncAccountBalance("h1", 120_000, "Typo", undefined, "correction");
  await syncAccountBalance("a1", 5_000);
  assert.deepEqual(sent, [
    { path: "/accounts/h1/balance", body: { balance: 125_000, reason: "value" } },
    { path: "/accounts/h1/balance", body: { balance: 120_000, note: "Typo", reason: "correction" } },
    { path: "/accounts/a1/balance", body: { balance: 5_000 } },
  ]);
});
