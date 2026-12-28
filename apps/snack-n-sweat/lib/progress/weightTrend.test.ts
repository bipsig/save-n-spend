import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const t = require("./weightTrend") as typeof import("./weightTrend");

const items = [
  { day: "2026-10-01", weightG: 73500 },
  { day: "2026-11-01", weightG: 72400 },
  { day: "2026-12-21", weightG: 71600 },
  { day: "2026-12-24", weightG: 71800 },
  { day: "2026-12-28", weightG: 71400 },
];

test("the average runs over up to 7 entries, not days", () => {
  assert.deepEqual(t.movingAverage([70000, 72000, 74000], 2), [70000, 71000, 73000]);
  assert.deepEqual(t.movingAverage([70000]), [70000]);
  const many = Array.from({ length: 9 }, (_, i) => 70000 + i * 100);
  assert.equal(t.movingAverage(many)[8], 70500, "entries 2 to 8");
});

test("tiles: now, the change over the range, and the distance to target in words", () => {
  assert.deepEqual(t.trendStats(items, 68000), { latestG: 71400, changeG: -2100, toTargetG: -3400 });
  assert.deepEqual(t.trendStats(items.slice(0, 1), null), { latestG: 73500, changeG: null, toTargetG: null });
  assert.deepEqual(t.trendStats([], 68000), { latestG: null, changeG: null, toTargetG: null });
  assert.equal(t.toTargetText(-3400, false), "3.4 kg");
  assert.equal(t.toTargetText(3400, false), "3.4 kg");
  assert.equal(t.toTargetText(40, false), "On target");
  assert.equal(t.toTargetText(-3400, true), "•• kg");
});

test("VoiceOver reads one sentence, and hides the amounts in privacy mode", () => {
  assert.equal(t.weightSummary(items, "3m", false), "Weight, last 3 months, chart. 71.4 kg now, down 2.1 kg.");
  assert.equal(t.weightSummary([{ day: "2026-12-01", weightG: 70000 }, { day: "2026-12-28", weightG: 70500 }], "1m", false), "Weight, last month, chart. 70.5 kg now, up 0.5 kg.");
  assert.equal(t.weightSummary(items, "3m", true), "Weight, last 3 months, chart. Amounts hidden.");
  assert.equal(t.weightSummary([], "all", false), "Weight, all time, chart. No weights yet.");
  assert.equal(t.weightSummary(items.slice(-1), "1y", false), "Weight, last year, chart. 71.4 kg now.");
});

test("entries sit by their day, and a touch picks the nearest", () => {
  const xs = t.xPositions(items, 0, 88);
  assert.equal(xs[0], 0);
  assert.equal(xs[4], 88);
  assert.ok(xs[1] > 30 && xs[1] < 32, "1 Nov is 31 of 88 days in");
  assert.deepEqual(t.xPositions(items.slice(0, 1), 10, 100), [60]);
  assert.equal(t.nearestIndex(xs, 87), 4);
  assert.equal(t.nearestIndex(xs, 2), 0);
  assert.equal(t.nearestIndex([], 2), null);
});

test("the scale holds every value and the target, on whole kilos", () => {
  const s = t.weightScale([71400, 73500], 68000);
  assert.ok(s.lo <= 67500 && s.hi >= 74000);
  assert.equal(s.lo % 1000, 0);
  assert.ok(s.ticks.length >= 2 && s.ticks.length <= 5);
  const flat = t.weightScale([70000, 70000], null);
  assert.ok(flat.hi > flat.lo);
});
