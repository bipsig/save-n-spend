// SNW-20 check S1 and S2: typed words read against the checked-in food table.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR } from "../../test/node";
import { indexFoods } from "../api/data/findFood";
import type { FoodTable } from "@snack-n-sweat/types";
import { itemsFromParsed, portionLine } from "./items";
import { parseMeal } from "./ruleParser";
import { itemsFromModel } from "./mealReader";

const file = JSON.parse(readFileSync(join(ROOT_DIR, "..", "snw-api", "src", "data", "foods.v2.json"), "utf8")) as FoodTable;
const index = indexFoods({ version: file.version, nutrients: file.nutrients, foods: file.foods, aliases: file.aliases, portions: file.portions });
const read = (text: string) => itemsFromParsed(parseMeal(text), index).map((r) => [r.name, r.foodId, portionLine(r), r.kcal]);

test("a count before gram flour or gram dal is a count of that food; a weight of it is its weight", () => {
  assert.deepEqual(parseMeal("2 gram flour chilla"), [{ name: "gram flour chilla", qty: 2, unit: null }]);
  assert.deepEqual(read("2 gram flour chilla"), [["gram flour chilla", "recipe:besan-chilla", "2 pieces · 140 g", 267]]);
  assert.deepEqual(read("besan chilla"), [["besan chilla", "recipe:besan-chilla", "1 piece · 70 g", 134]]);
  assert.deepEqual(read("100 g gram flour").map((r) => r.slice(0, 3)), [["gram flour", "fdc:174288", "100 g"]]);
  assert.deepEqual(read("black gram dal").map((r) => r.slice(0, 2)), [["black gram dal", "fdc:2707427"]]);
  assert.deepEqual(parseMeal("2 gram dal"), [{ name: "gram dal", qty: 2, unit: null }]);
  // Too many to be a count: 100 g of flour, as before.
  assert.deepEqual(parseMeal("100 gram flour"), [{ name: "flour", qty: 100, unit: "g" }]);
  assert.deepEqual(parseMeal("2 grams of rice"), [{ name: "rice", qty: 2, unit: "g" }]);
});

test("a weight of oats is dry oats; a bowl of oats is still cooked oatmeal", () => {
  assert.deepEqual(read("150 g oats"), [["oat", "fdc:2708489", "150 g", 569]]);
  assert.deepEqual(read("1 bowl oats"), [["oat", "fdc:2708381", "1 bowl · 200 g", 128]]);
  const [row] = itemsFromModel([{ name: "oats", quantity: 150, unit: "g", grams: 150, foodId: "fdc:2708381", guessKcal: 0 }], index);
  assert.deepEqual([row.foodId, row.grams, row.kcal], ["fdc:2708489", 150, 569]);
});
