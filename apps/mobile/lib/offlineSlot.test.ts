import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("@/store/session", { useSession: { getState: () => ({ user: null }) } });
const { offlineData, offlinePath, windowOf } = require("./offlineSlot") as typeof import("./offlineSlot");

test("a window relative to today is saved under the window it covered (gaps row 91)", () => {
  const IST = "Asia/Kolkata";
  const oct31 = new Date("2026-10-31T17:00:00Z"); // 22:30 on Saturday 31 Oct in Kolkata
  const nov1 = new Date("2026-10-31T19:00:00Z"); //  00:30 on Sunday 1 Nov
  const month = "/insights?period=month&offset=0&trips=entries";
  assert.equal(offlinePath(month, oct31, IST), `${month}#2026-10`);
  assert.notEqual(offlinePath(month, nov1, IST), offlinePath(month, oct31, IST), "November never reads October's copy");
  assert.equal(windowOf("/insights?period=day&offset=-1", nov1, IST), "2026-11-01");
  assert.equal(windowOf("/insights?period=week&offset=0", nov1, IST), "2026-10-26", "the week's Monday");
  assert.equal(windowOf("/insights?period=year&offset=0", nov1, IST), "2026");
  assert.equal(windowOf("/insights/category/abc?period=month&offset=0", nov1, IST), "2026-11");
  assert.equal(offlinePath("/dashboard/summary?period=month&since=x", oct31, IST), "/dashboard/summary?period=month#2026-10");
  assert.equal(windowOf("/dashboard/summary?period=all", oct31, IST), null);
  assert.equal(windowOf("/budgets", oct31, IST), "2026-10");
  assert.equal(windowOf("/budgets?month=2026-09", oct31, IST), null, "an absolute month is its own key");
  for (const p of ["/cash-flow", "/dashboard/insights?trips=entries", "/dashboard/health?trips=entries"]) assert.equal(windowOf(p, oct31, IST), "2026-10", p);
  // In LA it is still 31 Oct at 19:00Z.
  assert.equal(windowOf(month, nov1, "America/Los_Angeles"), "2026-10");
  for (const p of ["/accounts", "/bills", "/transactions?page=1", "/auth/me"]) assert.equal(offlinePath(p, oct31, IST), p);
});

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/offlineSlot.test.ts

test("Home's summary is saved under one path whatever `since` it was asked with", () => {
  const a = offlinePath("/dashboard/summary?since=2026-11-17T18%3A39%3A40.891Z");
  const b = offlinePath("/dashboard/summary?since=2026-11-17T18%3A41%3A00.210Z");
  assert.equal(a, "/dashboard/summary");
  assert.equal(b, a);
  assert.equal(offlinePath("/dashboard/summary"), "/dashboard/summary");
  // Any other parameter still keys its own copy.
  assert.equal(offlinePath("/dashboard/summary?since=x&month=2026-10"), "/dashboard/summary?month=2026-10");
});

test("every other path is saved as it is", () => {
  for (const p of ["/dashboard/insights", "/insights?period=day&offset=-3", "/transactions?since=x", "/auth/me", "/dashboard/summary-x?since=y"]) {
    assert.equal(offlinePath(p), p);
  }
});

test("the saved summary drops its since-last-opened digest, nothing else", () => {
  const summary = { income: 100, expenses: 50, sinceLastOpened: { transactions: 2, spent: 650, tripSpent: 400 } };
  assert.deepEqual(offlineData("/dashboard/summary?since=x", summary), { income: 100, expenses: 50 });
  assert.equal(summary.sinceLastOpened.transactions, 2); // the live answer on screen is untouched
  const plain = { income: 100 };
  assert.equal(offlineData("/dashboard/summary", plain), plain);
  // Another path keeps a field of the same name.
  const other = { sinceLastOpened: 1 };
  assert.equal(offlineData("/dashboard/insights", other), other);
  assert.equal(offlineData("/dashboard/summary", null), null);
});
