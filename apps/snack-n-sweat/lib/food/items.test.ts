import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";
import { indexFoods } from "../api/data/findFood";
import type { Food, FoodTable } from "@snack-n-sweat/types";
import { itemsFromParsed, portionLine, qtyUnit, sourceLine, toMealItem, totalKcal, withGrams, withQty } from "./items";
import { parseMeal } from "./ruleParser";
import { slotFor } from "./slot";

fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
const { draftProblem, mealBody, newDraft } = require("./draft") as typeof import("./draft");

const food = (id: string, name: string, kcal100: number, portions: Food["portions"], source: Food["source"] = "usda"): Food =>
  ({ id, name, kcal100, p100: null, c100: null, f100: null, portions, source });

// A made-up slice of the table, shaped like GET /foods.
const table: FoodTable = {
  version: 1,
  foods: [
    food("fdc:1", "Bread, chapati or roti", 297, [{ unit: "serving", grams: 40 }, { unit: "large roti", grams: 52 }, { unit: "piece", grams: 40 }]),
    food("recipe:dal-makhani", "dal makhani", 170, [{ unit: "katori", grams: 150 }], "recipe"),
    food("fdc:2", "Rice, white, cooked", 130, [{ unit: "serving", grams: 118 }, { unit: "plate", grams: 180 }, { unit: "bowl", grams: 150 }]),
    food("recipe:rajma", "rajma", 140, [{ unit: "katori", grams: 150 }, { unit: "bowl", grams: 200 }], "recipe"),
  ],
  aliases: { roti: ["fdc:1"], rice: ["fdc:2"], "dal makhani": ["recipe:dal-makhani"], "rajma chawal": ["recipe:rajma", "fdc:2"] },
  portions: { piece: 50, plate: 250, katori: 150, bowl: 150, cup: 150 },
};
const index = indexFoods(table);

test("a typed meal becomes rows with the table's grams and kcal", () => {
  const rows = itemsFromParsed(parseMeal("2 rotis with dal makhani and half plate rice"), index);
  assert.deepEqual(rows.map((r) => [r.name, r.qty, r.unit, r.grams, r.kcal, r.source]), [
    ["roti", 2, "piece", 80, 238, "usda"],
    ["dal makhani", 1, "katori", 150, 255, "recipe"],
    ["rice", 0.5, "plate", 90, 117, "usda"],
  ]);
  assert.equal(totalKcal(rows), 610);
});

test("a combined dish is one row per food; an unknown dish waits for a pick", () => {
  const rows = itemsFromParsed(parseMeal("rajma chawal and unicorn cake"), index);
  assert.deepEqual(rows.map((r) => r.name), ["rajma", "rice", "unicorn cake"]);
  assert.equal(rows[2].unmatched, true);
  assert.equal(draftProblem({ items: rows }), "Pick a dish for each row, or remove it");
});

test("with no unit typed, a food is counted in the app's own units, not USDA servings", () => {
  const [roti, rice] = itemsFromParsed(parseMeal("2 roti and rice"), index);
  assert.deepEqual([roti.unit, roti.grams, rice.unit, rice.grams], ["piece", 80, "bowl", 150]);
});

test("a unit the food has no portion for uses the table default and says it was guessed", () => {
  const [row] = itemsFromParsed(parseMeal("1 cup rice"), index);
  assert.equal(row.grams, 150);
  assert.equal(row.portionGuessed, true);
});

// Portions as the real table has them: rajma by katori or bowl, rice also by plate.
test("a combined dish takes the typed unit for each part that has it: 1 bowl rajma chawal", () => {
  const rows = itemsFromParsed(parseMeal("1 bowl rajma chawal"), index);
  assert.deepEqual(rows.map((r) => [r.name, r.qty, r.unit, r.grams, r.unitNotUsed]), [
    ["rajma", 1, "bowl", 200, undefined],
    ["rice", 1, "bowl", 150, undefined],
  ]);
});

test("a part with no portion in the typed unit keeps its usual unit and is flagged: rajma chawal one plate with pickle", () => {
  const rows = itemsFromParsed(parseMeal("rajma chawal one plate with pickle"), index);
  assert.deepEqual(rows.map((r) => [r.name, r.qty, r.unit, r.grams, r.unitNotUsed ?? null, r.unmatched ?? false]), [
    ["rajma", 1, "katori", 150, "plate", false],
    ["rice", 1, "plate", 180, null, false],
    ["pickle", 1, "serving", 0, null, true],
  ]);
  // Choosing a unit by hand clears the flag; the body sent never carries it.
  assert.equal(withQty(rows[0], 1, "bowl", index).unitNotUsed, undefined);
  assert.equal("unitNotUsed" in toMealItem(rows[0]), false);
});

test("editing quantity, unit or grams works the kcal out again from the food", () => {
  const [roti] = itemsFromParsed(parseMeal("2 roti"), index);
  const three = withQty(roti, 3, "piece", index);
  assert.deepEqual([three.grams, three.kcal], [120, 356]);
  const heavy = withGrams(three, 150, index);
  assert.equal(heavy.kcal, 446);
  assert.equal(portionLine(three), "3 pieces · 120 g");
  assert.equal(portionLine({ qty: 0.5, unit: "plate", grams: 90 }), "½ plate · 90 g");
  assert.equal(qtyUnit({ qty: 2, unit: "piece" }), "2 pieces", "the own-figure fields' hint: For 2 pieces");
  assert.equal(qtyUnit({ qty: 1.5, unit: "plate" }), "1.5 plates");
  assert.equal(qtyUnit({ qty: 1, unit: "bowl" }), "1 bowl");
  assert.equal(qtyUnit({ qty: 2, unit: "glass" }), "2 glasses");
});

test("the body sent is the contract's: no draft-only fields, text trimmed, kcal as shown", () => {
  const draft = { ...newDraft("lunch", new Date("2026-12-28T07:45:00Z")), text: "  2 roti ", items: itemsFromParsed(parseMeal("2 roti"), index) };
  const body = mealBody(draft);
  assert.equal(body.text, "2 roti");
  assert.deepEqual(Object.keys(body.items[0]).sort(), ["foodId", "grams", "kcal", "name", "qty", "source", "unit"]);
  assert.match(body.clientId, /^[a-z0-9]{26}$/);
  assert.equal(draftProblem(draft), null);
});

test("the slot comes from the time of day in the account's zone", () => {
  assert.equal(slotFor(new Date("2026-12-28T03:10:00Z"), "Asia/Kolkata"), "breakfast"); // 8:40
  assert.equal(slotFor(new Date("2026-12-28T07:45:00Z"), "Asia/Kolkata"), "lunch"); // 13:15
  assert.equal(slotFor(new Date("2026-12-28T12:00:00Z"), "Asia/Kolkata"), "snack"); // 17:30
  assert.equal(slotFor(new Date("2026-12-28T15:00:00Z"), "Asia/Kolkata"), "dinner"); // 20:30
  assert.equal(slotFor(new Date("2026-12-28T15:00:00Z"), "America/Los_Angeles"), "breakfast"); // 7:00
});

test("sourceLine names a USDA food by its table name, a recipe as ours, and nothing for the rest", () => {
  assert.equal(sourceLine({ source: "usda", foodName: "Bread, chappati or roti" }), "USDA · Bread, chappati or roti");
  assert.equal(sourceLine({ source: "usda" }), "USDA");
  assert.equal(sourceLine({ source: "recipe", foodName: "Chai" }), "Snack n Sweat recipe");
  assert.equal(sourceLine({ source: "mine" }), null);
  assert.equal(sourceLine({ source: "guess" }), null);
});
