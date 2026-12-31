import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fake, ROOT_DIR } from "../../test/node";
import type { MealItemBody, MyFood } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
fake("@/lib/api/client", { request: async () => ({ status: 200, data: null }) });
const t = require("./targets") as typeof import("./targets");
const v = require("./view") as typeof import("./view");
const { NUTRIENT } = require("./list") as typeof import("./list");
const { resultRows } = require("../restoreFile") as typeof import("../restoreFile");
const { indexFoods } = require("../api/data/findFood") as typeof import("../api/data/findFood");
const { NUTRIENTS } = require("./list") as typeof import("./list");

test("a typed target is a number above 0 in the shown unit; blank is no target, never 0", () => {
  assert.deepEqual(t.parseTarget("", "prot"), { ok: true, value: null });
  assert.deepEqual(t.parseTarget("  ", "prot"), { ok: true, value: null });
  assert.deepEqual(t.parseTarget("120", "prot"), { ok: true, value: 120_000 });
  assert.deepEqual(t.parseTarget("12.5", "prot"), { ok: true, value: 12_500 });
  assert.deepEqual(t.parseTarget("2,300", "na"), { ok: true, value: 2_300_000 });
  assert.deepEqual(t.parseTarget("2.4", "b12"), { ok: true, value: 2_400 });
  assert.deepEqual(t.parseTarget("0.9", "cu"), { ok: true, value: 900 });
  assert.deepEqual(t.parseTarget("0.95", "cu"), { ok: true, value: 950 }, "copper shows 2 decimals");
  assert.deepEqual(t.parseTarget("0", "prot"), { ok: false, problem: "Type a number above 0, or remove the target" });
  assert.deepEqual(t.parseTarget("12.55", "prot"), { ok: false, problem: "Use up to 1 decimal" });
  assert.deepEqual(t.parseTarget("abc", "prot"), { ok: false, problem: "Type a number like 120" });
  assert.deepEqual(t.parseTarget("-5", "prot"), { ok: false, problem: "Type a number like 120" });
  assert.equal(t.amountText(120_000), "120");
  assert.equal(t.amountText(2_400), "2.4");
  assert.equal(t.amountText(950), "0.95");
});

test("a target's row reads its number or No target, masked keeps the unit", () => {
  const targets = { prot: 120_000, na: 2_300_000 };
  assert.equal(t.targetText(targets, "prot", false), "120\u00a0g");
  assert.equal(t.targetText(targets, "na", false), "2,300\u00a0mg");
  assert.equal(t.targetText(targets, "fib", false), "No target");
  assert.equal(t.targetText(targets, "prot", true), "••\u00a0g");
  assert.equal(t.targetText(targets, "fib", true), "No target");
});

test("Goals names the targets set, in the list's order, with no numbers", () => {
  assert.deepEqual(t.targetsSummary({}), { value: "None set", sub: "Any nutrient you want to follow" });
  assert.deepEqual(t.targetsSummary({ fib: 30_000, prot: 120_000 }), { value: "2 set", sub: "Protein and fibre" });
  assert.deepEqual(t.targetsSummary({ prot: 1, fib: 1, na: 1, vc: 1 }), { value: "4 set", sub: "Protein, fibre and 2 more" });
  assert.deepEqual(t.targetsSummary({ prot: 1, vc: 1 }), { value: "2 set", sub: "Protein and Vitamin C" }, "a vitamin keeps its capital");
  assert.deepEqual(t.targetsSummary({ fib: 1, b1: 1 }).sub, "Fibre and thiamin (B1)");
  assert.deepEqual(t.targetsSummary({ b12: 1, fol: 1 }).sub, "Folate and Vitamin B12");
});

test("one target changes or goes; the rest of the set is sent as it was", () => {
  const set = { prot: 120_000, fib: 30_000 };
  assert.deepEqual(t.withTarget(set, "na", 2_000_000), { prot: 120_000, fib: 30_000, na: 2_000_000 });
  assert.deepEqual(t.withTarget(set, "prot", null), { fib: 30_000 });
  assert.deepEqual(set, { prot: 120_000, fib: 30_000 }, "the set on screen isn't changed in place");
  assert.deepEqual(t.targetsOf(undefined), {}, "a user from a server before targets has none");
  assert.deepEqual(t.targetsOf({ prot: 1, fib: null as unknown as number }), { prot: 1 });
});

test("a set target shows on Today's rows and its row reads of, and to go for a Reach", () => {
  const targets = { fib: 30_000, na: 2_000_000 };
  assert.deepEqual(v.todayKeys(targets), ["prot", "carb", "fat", "fib", "na"]);
  const row = v.nutrientRow("fib", { fib: 12_000 }, {}, 30_000, false);
  assert.deepEqual([row.value, row.left, row.bar], ["12 of 30\u00a0g", "18\u00a0g to go", 0.4]);
  const partial = v.nutrientRow("fib", { fib: 12_000 }, { fib: 1 }, 30_000, false);
  assert.deepEqual([partial.value, partial.left], ["at least 12 of 30\u00a0g", "at most 18\u00a0g to go"]);
  const over = v.nutrientRow("na", { na: 2_500_000 }, {}, 2_000_000, false);
  assert.deepEqual([over.left, over.bar], ["500\u00a0mg over", 1]);
});

test("own-figure fields: typed for the row's amount, saved per unit, blank left out and a typed 0 kept", () => {
  assert.equal(t.ownNutrientsPerUnit({}, 2), null);
  assert.equal(t.ownNutrientsPerUnit({ prot: "", na: " " }, 2), null);
  assert.deepEqual(t.ownNutrientsPerUnit({ prot: "9", sug: "0", na: "450" }, 1.5), { prot: 6_000, sug: 0, na: 300_000 });
  assert.equal(t.ownFieldsProblem({ prot: "9", na: "4.5.0" })?.key, "na");
  assert.equal(t.ownFieldsProblem({ prot: "9.25" })?.problem, "Use up to 1 decimal");
  assert.equal(t.ownFieldsProblem({ prot: "9", sug: "0" }), null);
  assert.deepEqual(t.OWN_KEYS.map((k) => NUTRIENT[k].tier), [1, 1, 1, 1, 1, 1, 1, 1], "only the Main nutrients");
});

test("own-figure keys are snw-api's OWN_NUTRIENT_KEYS", () => {
  const api = readFileSync(join(ROOT_DIR, "..", "snw-api", "src", "data", "nutrients.ts"), "utf8");
  const m = api.match(/OWN_NUTRIENT_KEYS = \[([^\]]+)\]/);
  assert.ok(m);
  assert.deepEqual(t.OWN_KEYS, m[1].split(",").map((s) => s.trim().replace(/"/g, "")));
});

test("a meal with an own figure that has nutrients previews them, as the server works them out", () => {
  const table = { version: 2, nutrients: NUTRIENTS.map(({ key, name, unit, tier }) => ({ key, name, unit, tier })), foods: [], aliases: {}, portions: {} };
  const index = indexFoods(table as never);
  const poha: MyFood = { key: "poha", label: "Poha", unit: "plate", grams: 180, kcalPerUnit: 270, nutrientsPerUnit: { prot: 6_000, sug: 0 }, updatedAt: "2026-12-30T00:00:00Z" };
  const item: MealItemBody = { name: "poha", foodId: "mine:poha", source: "mine", qty: 1.5, unit: "plate", grams: 270, kcal: 405 };
  const p = v.previewMeal([item], index, [poha]);
  assert.deepEqual(p?.items[0].nutrients, { n: { prot: 9_000, sug: 0 } });
  assert.equal(p?.nutrients.miss.carb, 1);
  assert.equal(v.previewMeal([item], index, [{ ...poha, nutrientsPerUnit: null }])?.items[0].nutrients?.untracked, "noFigures");
  assert.equal(v.previewMeal([item], index)?.items[0].nutrients?.untracked, "noFigures", "no own figures read: not tracked");
});

test("a restore that added nutrient targets says so; an older server's reply has no such row", () => {
  const zero = { meals: 0, workouts: 0, weights: 0, water: 0, usualMeals: 0, myFoods: 0 };
  const labels = (added: Record<string, unknown>) => resultRows({ added: { ...zero, goals: false, ...added }, skipped: zero } as never).map((r) => r.label);
  assert.deepEqual(labels({ goals: true, nutrientTargets: true }), ["Goals", "Nutrient targets"]);
  assert.deepEqual(labels({ nutrientTargets: true }), ["Nutrient targets"]);
  assert.deepEqual(labels({ goals: true }), ["Goals"]);
});
