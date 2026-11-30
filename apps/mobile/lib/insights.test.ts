import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/insights.test.ts
//
// The Day view without trips in its hours (gaps row 236), one clock style in tooltips (237) and
// "2 Nov" week labels (238).

fake("@/store/session", { useSession: { getState: () => ({ user: { prefs: { timeZone: "Asia/Kolkata" } } }) } });
fake("@/lib/query/useApiQuery", { useApiQuery: () => ({}) });
const ins = require("./insights") as typeof import("./insights");

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-20T06:30:00Z") }));
afterEach(() => mock.timers.reset());

const hours = (amounts: [number, number?][]) =>
  amounts.map(([amount, tripAmount], h) => ({ date: `2026-11-20T${String(h).padStart(2, "0")}`, amount, ...(tripAmount !== undefined ? { tripAmount } : {}) }));

test("Day view: a trip closed today stays out of the hours, as one Trips figure (gaps row 236)", () => {
  // Noon, before 11 pm: the trip's row has no hour bucket yet, but the Trips slice has it.
  const early = ins.dayWithoutTrips(hours([[0, 0], [1_000, 0], [500, 0]]), [{ categoryId: "trips", total: 30_000 }, { categoryId: "food", total: 1_500 }]);
  assert.deepEqual(early.hours.map((p) => p.amount), [0, 1_000, 500]);
  assert.equal(early.trips, 30_000);
  // After 11 pm the 23:00 bucket carries it: taken back out, so the chart doesn't jump.
  const late = ins.dayWithoutTrips(hours([[1_000, 0], [31_000, 30_000]]), [{ categoryId: "trips", total: 30_000 }]);
  assert.deepEqual(late.hours.map((p) => p.amount), [1_000, 1_000]);
  assert.deepEqual(ins.buildHourlyPattern(late.hours).cells.map((c) => c.amount), [1_000, 1_000]);
  assert.equal(ins.buildTrend(late.hours, "day").values.reduce((a, b) => a + b, 0), 2_000);
  // No trip today.
  assert.equal(ins.dayWithoutTrips(hours([[200]]), [{ categoryId: "food", total: 200 }]).trips, 0);
});

test("Projected today is the everyday pace plus today's trips, once", () => {
  const twelve = hours(Array.from({ length: 12 }, () => [100, 0] as [number, number]));
  assert.deepEqual(ins.projectDay(twelve), { total: 2_400, hoursRemaining: 12, avgPerHour: 100 });
  assert.deepEqual(ins.projectDay(twelve, 30_000), { total: 32_400, hoursRemaining: 12, avgPerHour: 100 });
});

test("tooltips print the clock the rows print (gaps row 237); the axis stays compact", () => {
  assert.deepEqual([0, 9, 12, 15, 23].map(ins.hourFull), ["12:00 am", "9:00 am", "12:00 pm", "3:00 pm", "11:00 pm"]);
  assert.deepEqual(ins.buildTrend(hours([[1], [2]]), "day").tipLabels, ["12:00 am", "1:00 am"]);
  assert.equal(ins.hourAbbr(15), "3p");
});

test("week series labels say 2 Nov, as every other label (gaps row 238)", () => {
  assert.equal(ins.seriesLabel("2026-11-02", "week"), "2 Nov");
  assert.equal(ins.seriesLabel("2025-12-29", "week"), "29 Dec 2025");
  assert.equal(ins.seriesLabel("2026-11-01", "month"), "Nov");
});
