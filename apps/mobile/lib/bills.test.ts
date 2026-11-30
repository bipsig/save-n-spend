import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import type { IBill } from "@save-n-spend/types";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/bills.test.ts
//
// Whether a bill row offers Pay and Skip (gaps row 230).

fake("@/store/session", { useSession: { getState: () => ({ user: { prefs: { timeZone: "Asia/Kolkata" } } }) } });
fake("@/lib/api", { patch: async () => ({}) });
fake("@/lib/query/useApiQuery", { useApiQuery: () => ({}) });
const bills = require("./bills") as typeof import("./bills");

// 30 Nov, 23:44 in India.
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-30T18:14:00Z") }));
afterEach(() => mock.timers.reset());

const bill = (b: Partial<IBill>): IBill => ({
  _id: "b", userId: "u", name: "Rent", amount: 1_000, category: null, dueDate: "2026-12-02T18:30:00.000Z", status: "pending", recurring: true, frequency: "monthly", ...b,
});

test("the server's settled decides: a bill due 3 Dec is payable on 30 Nov when it says so", () => {
  assert.equal(bills.isActionable(bill({ settled: false })), true);
  assert.equal(bills.isActionable(bill({ settled: true })), false);
  // Paid and paused are never actionable, whatever it says.
  assert.equal(bills.isActionable(bill({ settled: false, status: "paid" })), false);
  assert.equal(bills.isActionable(bill({ settled: false, pausedAt: "2026-11-01T00:00:00Z" })), false);
});

test("an older API sends no settled: a bill in a later month waits, as before", () => {
  assert.equal(bills.isActionable(bill({})), false);
  assert.equal(bills.isActionable(bill({ dueDate: "2026-11-29T18:30:00.000Z" })), true);
});
