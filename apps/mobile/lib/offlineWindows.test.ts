import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/offlineWindows.test.ts

fake("@/store/session", { useSession: { getState: () => ({ user: null }) } });
fake("@/lib/query/useApiQuery", { useApiQuery: () => ({ data: null }) });
const { offlinePath, windowOf } = require("./offlineSlot") as typeof import("./offlineSlot");
const { apiKey } = require("./query/core") as typeof import("./query/core");
const { budgetsPath } = require("./budgets") as typeof import("./budgets");

const IST = "Asia/Kolkata";
const sunday = new Date("2026-11-01T12:00:00Z"); // Sunday 1 Nov in Kolkata
const monday = new Date("2026-11-01T19:00:00Z"); // 00:30 on Monday 2 Nov

test("last week's review saved on Sunday is not served offline on Monday (gaps row 284)", () => {
  const lastWeek = "/reviews?period=week&offset=-1&trips=entries";
  assert.equal(windowOf(lastWeek, sunday, IST), "2026-10-26");
  assert.equal(windowOf(lastWeek, monday, IST), "2026-11-02");
  assert.notEqual(offlinePath(lastWeek, monday, IST), offlinePath(lastWeek, sunday, IST));
  assert.equal(windowOf("/reviews?period=month&offset=-1", new Date("2026-11-30T19:00:00Z"), IST), "2026-12", "the 1st is a new month");
});

test("a screen open across midnight moves to a new query entry, never keeping the old window (gaps row 292)", () => {
  const client = new QueryClient();
  const today = "/insights?period=day&offset=0&trips=entries";
  client.setQueryData(apiKey("u1", today, windowOf(today, sunday, IST)), { data: "Sunday" });
  assert.equal(client.getQueryData(apiKey("u1", today, windowOf(today, monday, IST))), undefined);
  // A path with no window keeps the plain key the write invalidation matches on.
  assert.deepEqual(apiKey("u1", "/bills", windowOf("/bills", monday, IST)), ["api", "u1", "/bills"]);
  assert.equal(apiKey("u1", today, "2026-11-02")[2], today);
});

test("the Budget screen asks this month the way Home does, past months by name (gaps row 294)", () => {
  assert.equal(budgetsPath("2026-12", "2026-12"), "/budgets");
  assert.equal(budgetsPath(undefined, "2026-12"), "/budgets");
  assert.equal(budgetsPath("2026-11", "2026-12"), "/budgets?month=2026-11");
});

test("the Budget screen turns a linked month into its offset (gaps row 174)", () => {
  const { offsetOfMonth } = require("./budgets") as typeof import("./budgets");
  assert.equal(offsetOfMonth("2026-09", "2026-10"), -1);
  assert.equal(offsetOfMonth("2025-12", "2026-02"), -2);
  assert.equal(offsetOfMonth("2026-10", "2026-10"), 0);
  assert.equal(offsetOfMonth("2026-11", "2026-10"), null, "a month yet to happen");
  assert.equal(offsetOfMonth("Sept", "2026-10"), null);
  assert.equal(offsetOfMonth(undefined, "2026-10"), null);
});
