import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/reviews.test.ts

const session = { user: { prefs: { timeZone: "Asia/Kolkata" } } };
fake("@/store/session", { useSession: Object.assign(() => null, { getState: () => session }) });
fake("@/lib/query/useApiQuery", { useApiQuery: () => ({ data: null }) });

const { listReviewMonths, listReviewWeeks } = require("./reviews") as typeof import("./reviews");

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
