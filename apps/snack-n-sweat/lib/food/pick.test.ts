import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR } from "../../test/node";
import { indexFoods } from "../api/data/findFood";
import type { FoodTable } from "@snack-n-sweat/types";
import { applyPick, pickedFor, searchDishes } from "./pick";
import { portionLine, type DraftItem } from "./items";

const row = (key: string, name: string, extra: Partial<DraftItem> = {}): DraftItem =>
  ({ key, name, foodId: null, source: "usda", qty: 1, unit: "piece", grams: 40, kcal: 100, ...extra });

test("a pick for a row replaces it in place; a pick for a new row is added at the end", () => {
  const rows = [row("a", "roti"), row("b", "unicorn cake", { unmatched: true }), row("c", "rice")];
  const picked = row("p", "cake");
  assert.deepEqual(applyPick(rows, "b", picked).map((r) => r.name), ["roti", "cake", "rice"]);
  assert.deepEqual(applyPick(rows, "new", picked).map((r) => r.name), ["roti", "unicorn cake", "rice", "cake"]);
});

// SNW-20 check S3, on the checked-in food table.
const file = JSON.parse(readFileSync(join(ROOT_DIR, "..", "snw-api", "src", "data", "foods.v2.json"), "utf8")) as FoodTable;
const index = indexFoods({ version: file.version, nutrients: file.nutrients, foods: file.foods, aliases: file.aliases, portions: file.portions });

test("picking a dish for a row with a typed weight keeps the weight; the pick list searches the row's name", () => {
  const found = searchDishes("high protein museli", index);
  assert.equal(found.byWord, true, "nothing for the whole name, so its words");
  assert.equal(found.foods[0].id, "fdc:169075");
  assert.equal(searchDishes("muesli", index).byWord, false);
  const muesli = found.foods[0];
  const kept = pickedFor(muesli, { name: "high protein museli", qty: 150, unit: "g" }, index);
  assert.deepEqual([kept.foodId, portionLine(kept), kept.kcal], ["fdc:169075", "150 g", 528]);
  const counted = pickedFor(muesli, { name: "museli", qty: 2, unit: "bowl" }, index);
  assert.deepEqual([portionLine(counted), counted.kcal], ["1 bowl · 55 g", 194], "a counted row still takes the dish's usual portion");
  assert.equal(portionLine(pickedFor(muesli, null, index)), "1 bowl · 55 g");
});
