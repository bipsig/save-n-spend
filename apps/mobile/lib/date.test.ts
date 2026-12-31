import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/date.test.ts
//
// lib/date.ts and lib/dateRange.ts with the clock fixed and the account zone set.

const session = { user: { prefs: { timeZone: "Asia/Kolkata" } } };
fake("@/store/session", { useSession: { getState: () => session } });

const date = require("./date") as typeof import("./date");
const range = require("./dateRange") as typeof import("./dateRange");

// 00:30 on Monday 16 Nov 2026 in India; the device's UTC date is still the 15th.
const NOW = Date.parse("2026-11-15T19:00:00Z");
const istMidnight = (day: string) => new Date(Date.parse(`${day}T00:00:00+05:30`)).toISOString();

beforeEach(() => {
  session.user.prefs.timeZone = "Asia/Kolkata";
  mock.timers.enable({ apis: ["Date"], now: NOW });
});
afterEach(() => mock.timers.reset());

test("rows say Today and Yesterday by the account's day", () => {
  assert.match(date.formatTxnDate("2026-11-15T18:45:00Z"), /^Today, /);
  assert.match(date.formatTxnDate("2026-11-15T18:15:00Z"), /^Yesterday, /);
  assert.equal(date.formatTxnDate("2026-11-15T18:45:00Z"), "Today, 12:15 am");
  assert.equal(date.formatTxnDate("2026-11-15T10:28:00Z"), "Yesterday, 3:58 pm");
  assert.equal(date.formatTxnDate("2026-11-10T06:00:00Z"), "10 Nov");
  // An older year keeps its year.
  assert.equal(date.formatTxnDate("2025-03-05T06:00:00Z"), "5 Mar 2025");
  // The same instant in New York is still the 15th.
  session.user.prefs.timeZone = "America/New_York";
  assert.match(date.formatTxnDate("2026-11-15T18:45:00Z"), /^Today, /);
  assert.match(date.formatTxnDate("2026-11-15T03:00:00Z"), /^Yesterday, /);
});

test("due labels count whole days in the account's zone", () => {
  assert.equal(date.formatDueLabel(istMidnight("2026-11-16"), "pending"), "Due today");
  assert.equal(date.formatDueLabel(istMidnight("2026-11-17"), "pending"), "Due tomorrow");
  assert.equal(date.formatDueLabel(istMidnight("2026-11-19"), "pending"), "Due in 3 days");
  assert.equal(date.formatDueLabel(istMidnight("2026-11-15"), "overdue"), "Overdue by 1 day");
  assert.equal(date.formatDueLabel(istMidnight("2026-11-13"), "overdue"), "Overdue by 3 days");
  // A paid bill names the day, never a time.
  assert.equal(date.formatDueLabel(istMidnight("2026-11-20"), "paid", "2026-11-15T19:00:00Z"), "Paid today");
  assert.equal(date.formatDueLabel(istMidnight("2026-11-20"), "paid", "2026-11-15T18:15:00Z"), "Paid yesterday");
  assert.equal(date.formatDueLabel(istMidnight("2026-11-20"), "paid", "2026-11-12T06:00:00Z"), "Paid 12 Nov");
});

test("rolling a due date clamps to the month's last day, in the account's zone", () => {
  const roll = (dueDate: string, frequency: "monthly" | "yearly") => date.rollDueDate({ dueDate, frequency });
  assert.equal(roll(istMidnight("2026-01-31"), "monthly"), istMidnight("2026-02-28"));
  assert.equal(roll(istMidnight("2028-01-31"), "monthly"), istMidnight("2028-02-29"));
  assert.equal(roll(istMidnight("2026-12-15"), "monthly"), istMidnight("2027-01-15"));
  assert.equal(roll(istMidnight("2028-02-29"), "yearly"), istMidnight("2029-02-28"));
});

test("rolling keeps the anchor day: a bill on the 31st due 28 Feb next falls due 31 Mar (gaps row 229)", () => {
  assert.equal(date.rollDueDate({ dueDate: istMidnight("2027-02-28"), dueDay: "2027-02-28", anchorDay: 31, frequency: "monthly" }), istMidnight("2027-03-31"));
  assert.equal(date.rollDueDate({ dueDate: istMidnight("2027-04-30"), dueDay: "2027-04-30", anchorDay: 31, frequency: "monthly" }), istMidnight("2027-05-31"));
  assert.equal(date.rollDueDate({ dueDate: istMidnight("2029-02-28"), dueDay: "2029-02-28", anchorDay: 29, frequency: "yearly" }), istMidnight("2030-02-28"));
  // The stored day wins over the instant, which a zone change would move.
  session.user.prefs.timeZone = "America/Los_Angeles";
  assert.equal(date.rollDueDate({ dueDate: istMidnight("2026-12-01"), dueDay: "2026-12-01", anchorDay: 1, frequency: "monthly" }), "2027-01-01T08:00:00.000Z");
});

test("Activity headers", () => {
  assert.equal(date.formatFullDate("2026-11-30T19:00:00Z"), "1 Dec 2026");
  assert.equal(date.formatFullDate("2026-09-12T06:00:00Z"), "12 Sep 2026");
});

test("ranges anchor on today in the account's zone", () => {
  assert.deepEqual(range.rangeBounds("day"), { startDate: "2026-11-16", endDate: "2026-11-16" });
  assert.deepEqual(range.rangeBounds("day", -1), { startDate: "2026-11-15", endDate: "2026-11-15" });
  assert.deepEqual(range.rangeBounds("day", 1), { startDate: "2026-11-17", endDate: "2026-11-16" });
  session.user.prefs.timeZone = "America/New_York";
  assert.deepEqual(range.rangeBounds("day"), { startDate: "2026-11-15", endDate: "2026-11-15" });
});

test("week, month and year windows: Monday start, past ones whole, the current one clamped to today", () => {
  assert.deepEqual(range.rangeBounds("week"), { startDate: "2026-11-16", endDate: "2026-11-16" });
  assert.deepEqual(range.rangeBounds("week", -1), { startDate: "2026-11-09", endDate: "2026-11-15" });
  assert.deepEqual(range.rangeBounds("month"), { startDate: "2026-11-01", endDate: "2026-11-16" });
  assert.deepEqual(range.rangeBounds("month", -9), { startDate: "2026-02-01", endDate: "2026-02-28" });
  assert.deepEqual(range.rangeBounds("month", -11), { startDate: "2025-12-01", endDate: "2025-12-31" });
  assert.deepEqual(range.rangeBounds("year"), { startDate: "2026-01-01", endDate: "2026-11-16" });
  assert.deepEqual(range.rangeBounds("year", -1), { startDate: "2025-01-01", endDate: "2025-12-31" });
  assert.deepEqual(range.rangeBounds("all"), {});
});

test("range labels for the summary card and the navigator", () => {
  // Sentence case: the capitals come from Caps and the PDF's CSS (gaps row 147).
  assert.equal(range.rangeLabel("day"), "16 Nov 2026");
  assert.equal(range.rangeLabel("week", -1), "9–15 Nov 2026");
  assert.equal(range.rangeLabel("week", -3), "26 Oct – 1 Nov 2026");
  assert.equal(range.rangeLabel("week", -11), "31 Aug – 6 Sep 2026");
  assert.equal(range.rangeLabel("month", -2), "September 2026");
  assert.equal(range.rangeLabel("month"), "November 2026");
  assert.equal(range.rangeLabel("year", -1), "2025");
  assert.equal(range.rangeLabel("all"), "All time");

  assert.equal(range.rangeNavLabel("day"), "Today");
  assert.equal(range.rangeNavLabel("day", -1), "Yesterday");
  assert.equal(range.rangeNavLabel("day", -2), "14 Nov");
  assert.equal(range.rangeNavLabel("week"), "This week");
  assert.equal(range.rangeNavLabel("week", -1), "Last week");
  assert.equal(range.rangeNavLabel("week", -3), "26 Oct – 1 Nov");
  assert.equal(range.rangeNavLabel("week", -11), "31 Aug – 6 Sep");
  assert.equal(range.rangeNavLabel("week", -51), "24–30 Nov 2025");
  assert.equal(range.rangeNavLabel("month"), "This month");
  assert.equal(range.rangeNavLabel("month", -1), "Last month");
  assert.equal(range.rangeNavLabel("month", -2), "September 2026");
  assert.equal(range.rangeNavLabel("year"), "This year");
  assert.equal(range.rangeNavLabel("year", -1), "Last year");
  assert.equal(range.rangeNavLabel("year", -2), "2024");
  assert.equal(range.rangeNavLabel("all"), "All time");
});

test("isRangeKey accepts only the five keys", () => {
  for (const key of ["day", "week", "month", "year", "all"]) assert.equal(range.isRangeKey(key), true);
  for (const value of ["Day", "", "quarter", 1, null, undefined]) assert.equal(range.isRangeKey(value), false);
});

test("SNS-246: a zone that can't be read opens pickers on the phone's today, not 1970", () => {
  const warn = mock.method(console, "warn", () => {});
  session.user.prefs.timeZone = "Not/AZone";
  const picked = date.startOfToday();
  const now = new Date(NOW);
  assert.deepEqual([picked.getFullYear(), picked.getMonth(), picked.getDate()], [now.getFullYear(), now.getMonth(), now.getDate()]);
  assert.equal(warn.mock.callCount(), 1);
  warn.mock.restore();
});

test("SNS-246: a readable zone still opens on the account's today", () => {
  const picked = date.startOfToday();
  assert.deepEqual([picked.getFullYear(), picked.getMonth() + 1, picked.getDate()], [2026, 11, 16]);
});

test("SNS-246: a day before the account's today is refused on save; today and January are not", () => {
  mock.timers.setTime(Date.parse("2026-12-31T06:00:00Z"));
  assert.equal(date.beforeToday(new Date(2026, 11, 30)), true);
  assert.equal(date.beforeToday(new Date(2026, 11, 31)), false);
  assert.equal(date.beforeToday(new Date(2027, 0, 1)), false);
  // The wheel's own wrap: January of this year is in the past, and is refused rather than snapped.
  assert.equal(date.beforeToday(new Date(2026, 0, 31)), true);
});

test("SNS-246: no new-entry date wheel is floored at today, so December spins into January", () => {
  const files = ["../app/add-goal.tsx", "../components/sheets/EditBillSheet.tsx", "../components/sheets/TripSheet.tsx"];
  for (const file of files) {
    const src = readFileSync(join(__dirname, file), "utf8");
    assert.doesNotMatch(src, /minimumDate=\{[^}]*startOfToday\(\)/, file);
  }
});
