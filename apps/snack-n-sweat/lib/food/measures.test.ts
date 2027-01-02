// SNW-226: grams and millilitres typed in a meal set the grams directly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";
import { indexFoods } from "../api/data/findFood";
import type { Food, FoodTable, MyFood } from "@snack-n-sweat/types";
import { gramsPerMl, itemsFromParsed, portionLine, qtyUnit, withGrams, withQty, withUnit } from "./items";
import { parseMeal } from "./ruleParser";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
const { draftProblem } = require("./draft") as typeof import("./draft");
const { ownFigureBody } = require("./usual") as typeof import("./usual");

const food = (id: string, name: string, kcal100: number, portions: Food["portions"], source: Food["source"] = "usda"): Food =>
  ({ id, name, kcal100, portions, source });

const table: FoodTable = {
  version: 2,
  foods: [
    food("fdc:10", "Cereals ready-to-eat, ALPEN", 352, [{ unit: "cup", grams: 45 }, { unit: "bowl", grams: 60 }]),
    food("fdc:11", "Milk, NFS", 61, [{ unit: "glass", grams: 250 }, { unit: "cup", grams: 150 }]),
    food("fdc:12", "Honey", 304, [{ unit: "spoon", grams: 21 }]),
    food("fdc:13", "Ghee, clarified butter", 876, [{ unit: "spoon", grams: 13 }]),
    food("fdc:14", "Vegetable oil, NFS", 900, [{ unit: "spoon", grams: 14 }]),
    food("fdc:15", "Almonds, honey roasted", 579, [{ unit: "handful", grams: 28 }]),
    food("fdc:2", "Rice, white, cooked", 130, [{ unit: "plate", grams: 180 }, { unit: "bowl", grams: 150 }]),
    food("recipe:rajma", "rajma", 140, [{ unit: "katori", grams: 150 }], "recipe"),
  ],
  aliases: { muesli: ["fdc:10"], museli: ["fdc:10"], milk: ["fdc:11"], honey: ["fdc:12"], ghee: ["fdc:13"], oil: ["fdc:14"], rice: ["fdc:2"], "rajma chawal": ["recipe:rajma", "fdc:2"] },
  portions: { piece: 50, bowl: 150, cup: 150, glass: 250, serving: 150 },
};
const index = indexFoods(table);
const rows = (text: string, mine: MyFood[] = []) => itemsFromParsed(parseMeal(text), index, mine);
const view = (text: string) => rows(text).map((r) => [r.name, r.qty, r.unit, r.grams, r.kcal, r.portionGuessed ?? false, r.unmatched ?? false]);

test("150 g muesli with 150 ml milk: grams are the typed number, never a guessed portion", () => {
  assert.deepEqual(view("150 g muesli, 150 ml milk"), [
    ["muesli", 150, "g", 150, 528, false, false],
    ["milk", 150, "ml", 150, 92, false, false],
  ]);
});

test("the report's words on a table without 'high protein museli': the weight is kept for the pick", () => {
  assert.deepEqual(view("150gm of high protein museli with 150ml milk"), [
    ["high protein museli", 150, "g", 150, 0, false, true],
    ["milk", 150, "ml", 150, 92, false, false],
  ]);
});

test("kilos and litres are a thousand; oil and ghee are lighter than water, honey heavier", () => {
  assert.deepEqual(view("1.5kg rice"), [["rice", 1500, "g", 1500, 1950, false, false]]);
  assert.deepEqual(view("1 litre milk"), [["milk", 1000, "ml", 1000, 610, false, false]]);
  assert.deepEqual(view("15 ml honey"), [["honey", 15, "ml", 21, 64, false, false]]);
  assert.deepEqual(view("10 ml ghee"), [["ghee", 10, "ml", 9, 79, false, false]]);
  assert.deepEqual(view("10 ml oil"), [["oil", 10, "ml", 9, 81, false, false]]);
  assert.equal(gramsPerMl("Almonds, honey roasted"), 1, "a food's first words decide, not a flavour");
  assert.equal(gramsPerMl("Olive oil"), 0.92);
  assert.equal(gramsPerMl("Oil, mustard"), 0.92);
});

test("a combined dish by weight shares it in the ratio of its parts' usual portions", () => {
  // Rajma's usual is a 150 g katori, rice's a 150 g bowl.
  assert.deepEqual(view("300 g rajma chawal"), [
    ["rajma", 150, "g", 150, 210, false, false],
    ["rice", 150, "g", 150, 195, false, false],
  ]);
});

test("mixes with cups and pieces keep each item's own unit", () => {
  assert.deepEqual(rows("1 cup milk and 100 g muesli").map((r) => [r.qty, r.unit, r.grams]), [[1, "cup", 150], [100, "g", 100]]);
});

test("a weight reads as '150 g'; a volume adds its grams", () => {
  assert.equal(qtyUnit({ qty: 150, unit: "g" }), "150 g");
  assert.equal(portionLine({ qty: 150, unit: "g", grams: 150 }), "150 g");
  assert.equal(portionLine({ qty: 15, unit: "ml", grams: 21 }), "15 ml · 21 g");
});

test("the unit chips keep the amount when moving into or out of g and ml", () => {
  const [bowl] = rows("1 bowl muesli");
  assert.deepEqual([bowl.grams, bowl.kcal], [60, 211]);
  const g = withUnit(bowl, "g", index);
  assert.deepEqual([g.qty, g.unit, g.grams, g.kcal], [60, "g", 60, 211]);
  const back = withUnit(withGrams(g, 120, index), "bowl", index);
  assert.deepEqual([back.qty, back.unit, back.grams], [2, "bowl", 120]);
  const [honey] = rows("1 spoon honey");
  const ml = withUnit(honey, "ml", index);
  assert.deepEqual([ml.qty, ml.unit, ml.grams], [15, "ml", 21]);
  // Stepping 150 g by 10 works the kcal out from the food.
  const more = withQty(withUnit(bowl, "g", index), 160, "g", index);
  assert.deepEqual([more.grams, more.kcal], [160, 563]);
  // Typing grams on a weight row moves its quantity too.
  assert.equal(withGrams(g, 75, index).qty, 75);
});

test("a kept figure from a weight is one serving of that weight, and 200 g of it later scales", () => {
  assert.deepEqual(ownFigureBody({ name: "high protein museli", qty: 150, unit: "g", grams: 150, kcal: 570 }), {
    label: "high protein museli", unit: "serving", grams: 150, kcalPerUnit: 570, nutrientsPerUnit: null,
  });
  const mine: MyFood = { key: "high protein museli", label: "high protein museli", unit: "serving", grams: 150, kcalPerUnit: 570 } as MyFood;
  const [row] = rows("200 g high protein museli", mine ? [mine] : []);
  assert.deepEqual([row.source, row.qty, row.unit, row.grams, row.kcal], ["mine", 200, "g", 200, 760]);
});

test("a row over the server's 5,000 g cap can't be saved", () => {
  assert.equal(draftProblem({ items: rows("6 kg milk") }), "An item can be at most 5,000 g");
});
