import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/periodText.test.ts

const session = { user: { prefs: { timeZone: "Asia/Kolkata" } } };
fake("@/store/session", { useSession: { getState: () => session } });

const { periodText } = require("./dateRange") as typeof import("./dateRange");

// 00:30 on Monday 16 Nov 2026 in India.
const NOW = Date.parse("2026-11-15T19:00:00Z");

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
afterEach(() => mock.timers.reset());

test("a sentence never reads 'in today' or 'in this week' (gaps row 96)", () => {
  assert.equal(periodText("day", 0, "phrase"), "today");
  assert.equal(periodText("day", -1, "phrase"), "yesterday");
  assert.equal(periodText("day", -3, "phrase"), "on 13 Nov");
  assert.equal(periodText("week", 0, "phrase"), "this week");
  assert.equal(periodText("month", -1, "phrase"), "last month");
  assert.equal(periodText("month", -2, "phrase"), "in September 2026");
  assert.equal(periodText("year", -2, "phrase"), "in 2024");
  assert.equal(periodText("all", 0, "phrase"), "at all");
});

test("the name form lower-cases only the relative names", () => {
  assert.equal(periodText("day", 0, "name"), "today");
  assert.equal(periodText("week", -1, "name"), "last week");
  assert.equal(periodText("month", -2, "name"), "September 2026");
  assert.equal(periodText("all", 0, "name"), "all time");
});

test("files name the dates, so 'This month' can't go stale (gaps row 96)", () => {
  assert.equal(periodText("month", 0, "title"), "This month");
  assert.equal(periodText("month", 0, "absolute"), "November 2026");
  assert.equal(periodText("day", 0, "absolute"), "16 Nov 2026");
  assert.equal(periodText("week", 0, "absolute"), "16–22 Nov 2026");
  assert.equal(periodText("year", 0, "absolute"), "2026");
});
