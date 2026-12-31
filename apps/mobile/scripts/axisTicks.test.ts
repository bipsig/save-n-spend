import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";
import { distinctTicks } from "../components/charts/axisTicks";

fake("@/store/settings", { useSettings: { getState: () => ({ privacyMode: false, peeking: false }) } });
const { formatCompactExact } = require("../lib/format/compact") as typeof import("../lib/format/compact");

// Gaps row 313: a holding with no profit yet drew "₹0" four times on the profit axis.

const ticksOf = (lo: number, hi: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);

test("a flat range keeps one tick per label", () => {
  const ticks = ticksOf(-0.12, 0.12, 3);
  assert.deepEqual(ticks.map((v) => formatCompactExact(v)), ["₹0", "₹0", "₹0", "₹0"]);
  assert.deepEqual(distinctTicks(ticks, (v) => formatCompactExact(v)), [ticks[0]]);
});

test("a real range keeps every tick", () => {
  const ticks = ticksOf(-50_000, 1_50_000, 3);
  assert.equal(distinctTicks(ticks, (v) => formatCompactExact(v)).length, 4);
});
