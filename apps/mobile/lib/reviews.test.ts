import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/reviews.test.ts

type State = { user: { prefs: { timeZone: string }; createdAt?: string } };
const session: State = { user: { prefs: { timeZone: "Asia/Kolkata" } } };
fake("@/store/session", { useSession: Object.assign((pick: (s: State) => unknown) => pick(session), { getState: () => session }) });
// What each read has answered so far, by path; a missing path has not answered.
const answers = new Map<string, unknown>();
fake("@/lib/query/useApiQuery", { useApiQuery: (path: string | null) => ({ data: path ? answers.get(path) ?? null : null }) });

const { billsLine, listReviewMonths, listReviewWeeks, useHistoryStart } = require("./reviews") as typeof import("./reviews");

// Monday 16 Nov 2026 in India.
const NOW = Date.parse("2026-11-15T19:00:00Z");
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
afterEach(() => mock.timers.reset());

test("with no first day yet, the history lists twelve closed periods", () => {
  assert.equal(listReviewMonths().length, 12);
  assert.equal(listReviewWeeks(null).length, 12);
  assert.equal(listReviewMonths()[0].label, "Last month");
});

test("the history stops at the account's first period (gaps row 285)", () => {
  // Joined 20 Sep: September and October are closed, nothing before.
  assert.deepEqual(listReviewMonths("2026-09-20").map((r) => r.offset), [-1, -2]);
  // Weeks start Monday: 14 Sep–20 Sep holds the first day, so it is the last row.
  const weeks = listReviewWeeks("2026-09-20");
  assert.equal(weeks.length, 9);
  assert.equal(weeks[weeks.length - 1].label, "14–20 Sep");
  // Joined this month: no closed month yet.
  assert.deepEqual(listReviewMonths("2026-11-02"), []);
  // A long history still lists only twelve.
  assert.equal(listReviewMonths("2020-01-01").length, 12);
});

test("before the transactions read answers, the history starts at sign-up, not twelve periods back (gaps row 285)", () => {
  answers.clear();
  session.user.createdAt = "2026-09-20T06:00:00Z";
  assert.equal(useHistoryStart(), "2026-09-20");
  assert.deepEqual(listReviewMonths(useHistoryStart()).map((r) => r.offset), [-1, -2]);
  // Once it answers, an older transaction (a restored backup) moves the start back.
  answers.set("/transactions?limit=1", { items: [{ occurredAt: "2026-11-10T06:00:00Z" }], total: 2 });
  assert.equal(useHistoryStart(), "2026-09-20");
  answers.set("/transactions?limit=1&page=2", { items: [{ occurredAt: "2026-05-02T06:00:00Z" }], total: 2 });
  assert.equal(useHistoryStart(), "2026-05-02");
  // No sign-up day and nothing read yet: unknown, so all twelve.
  answers.clear();
  delete session.user.createdAt;
  assert.equal(useHistoryStart(), null);
});

test("the bills card says how many were due and how many paid, true for a bill paid ahead (gaps rows 331, 330)", () => {
  // An on-time recurring bill, and January's two bills paid on 30 December.
  assert.equal(billsLine(1, 1), "1 bill due this period · 1 paid");
  assert.equal(billsLine(2, 2), "2 bills due this period · 2 paid");
  // December, holding one bill paid ahead for January as well as its own.
  assert.equal(billsLine(3, 2), "2 bills due this period · 3 paid");
  assert.equal(billsLine(0, 2), "2 bills due this period · 0 paid");
  assert.equal(billsLine(1, 0), "1 bill paid this period");
});
