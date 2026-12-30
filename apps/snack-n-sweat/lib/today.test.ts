import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";
import type { Meal } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const { countText, groupDigits, healthText } = require("./format/health") as typeof import("./format/health");
const { dayHeading, FAB_GUTTER, glassesWord, itemsLine, mealsInOrder, ringShare, timeIn, waterBars } = require("./today") as typeof import("./today");
const { fab, spacing } = require("../theme/spacing") as typeof import("../theme/spacing");

test("a card row on Today ends left of the floating +, on a narrow and a wide phone", () => {
  for (const width of [375, 402]) {
    const rowRight = width - 20 - 1 - 18 - FAB_GUTTER;
    const fabLeft = width - fab.right - fab.size;
    assert.ok(fabLeft - rowRight >= spacing.sm, `${width} pt: row ends at ${rowRight}, the + starts at ${fabLeft}`);
  }
});

test("kcal left reads in words, never a negative", () => {
  assert.equal(healthText(580, "kcalLeft", false), "580 kcal left");
  assert.equal(healthText(-120, "kcalLeft", false), "120 kcal over");
  assert.equal(healthText(0, "kcalLeft", false), "0 kcal left");
});

test("privacy mode masks every figure and keeps the words", () => {
  assert.equal(healthText(1420, "kcalNumber", true), "•••");
  assert.equal(healthText(1420, "kcal", true), "••• kcal");
  assert.equal(healthText(-120, "kcalLeft", true), "••• kcal left");
  assert.equal(healthText(71400, "weight", true), "•• kg");
  assert.equal(healthText(-600, "weightChange", true), "•• kg");
  assert.equal(countText(2, 4, true), "• of •");
  assert.equal(healthText(290, "burned", true), "About ••• kcal burned");
});

test("weights are grams shown as kg with one decimal; a change carries its sign", () => {
  assert.equal(healthText(71400, "weight", false), "71.4 kg");
  assert.equal(healthText(-600, "weightChange", false), "−0.6 kg");
  assert.equal(healthText(400, "weightChange", false), "+0.4 kg");
  assert.equal(healthText(30, "weightChange", false), "No change");
});

test("figures group the Indian way", () => {
  assert.equal(groupDigits(1420), "1,420");
  assert.equal(groupDigits(125000), "1,25,000");
  assert.equal(groupDigits(999), "999");
});

test("counts: 2 of 4, or the bare number with no goal", () => {
  assert.equal(countText(2, 4, false), "2 of 4");
  assert.equal(countText(2, null, false), "2");
});

test("the ring fills to the share of the target, capped, and not at all without one", () => {
  assert.equal(ringShare(1420, 2000), 0.71);
  assert.equal(ringShare(2600, 2000), 1);
  assert.equal(ringShare(500, null), null);
});

const meal = (slot: Meal["slot"], eatenAt: string, names: string[]): Meal =>
  ({ slot, eatenAt, items: names.map((name) => ({ name, foodId: null, source: "usda", qty: 1, unit: "piece", grams: 100, kcal: 100 })) }) as Meal;

test("meals list in slot order, then time; items read as one line", () => {
  const ordered = mealsInOrder([meal("snack", "2026-12-28T12:00:00Z", ["samosa"]), meal("breakfast", "2026-12-28T03:10:00Z", ["poha", "chai"]), meal("lunch", "2026-12-28T07:45:00Z", ["roti"])]);
  assert.deepEqual(ordered.map((m) => m.slot), ["breakfast", "lunch", "snack"]);
  assert.equal(itemsLine(ordered[0]), "Poha, chai");
});

test("times and the heading are the account's, not the phone's", () => {
  assert.equal(timeIn("2026-12-28T03:10:00Z", "Asia/Kolkata"), "8:40 am");
  assert.equal(timeIn("2026-12-28T03:10:00Z", "America/Los_Angeles"), "7:10 pm");
  assert.equal(dayHeading("2026-12-28"), "Monday, 28 Dec");
});

test("water bars", () => {
  assert.deepEqual(waterBars(2, 4), [true, true, false, false]);
  assert.equal(waterBars(0, null).length, 8);
});

test("the water count reads glass for one, glasses otherwise", () => {
  assert.equal(`${countText(1, null, false)} ${glassesWord(1, null)}`, "1 glass");
  assert.equal(`${countText(0, null, false)} ${glassesWord(0, null)}`, "0 glasses");
  assert.equal(`${countText(3, null, false)} ${glassesWord(3, null)}`, "3 glasses");
  assert.equal(`${countText(1, 8, false)} ${glassesWord(1, 8)}`, "1 of 8 glasses");
  assert.equal(`${countText(1, 1, false)} ${glassesWord(1, 1)}`, "1 of 1 glass");
});
