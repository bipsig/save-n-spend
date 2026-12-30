import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";
import type { FoodTable, UsualMeal } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
const usual = require("./usual") as typeof import("./usual");
const { mealBody, newDraft } = require("./draft") as typeof import("./draft");
const { itemsFromParsed } = require("./items") as typeof import("./items");
const { indexFoods } = require("@/lib/api/data/findFood") as typeof import("@/lib/api/data/findFood");

const office: UsualMeal = {
  _id: "64b000000000000000000001", name: "Office lunch", kcal: 640, uses: 3, lastUsedAt: null,
  items: [{ name: "roti", foodId: "fdc:1", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 238 }],
};

test("a usual meal chip names it and its kcal, masked in privacy mode", () => {
  assert.equal(usual.usualChipLabel(office, false), "Office lunch · 640 kcal");
  assert.equal(usual.usualChipLabel({ ...office, kcal: 1250 }, false), "Office lunch · 1,250 kcal");
  assert.equal(usual.usualChipLabel(office, true), "Office lunch · ••• kcal");
});

test("a usual meal fills the draft and the POST counts a use of it", () => {
  const d = usual.draftWithUsual({ ...newDraft("lunch"), text: "poha" }, office);
  assert.equal(mealBody(d).text, null, "half-typed text isn't saved with a usual meal");
  assert.equal(d.parser, "usual");
  assert.equal(d.items.length, 1);
  assert.ok(d.items[0].key);
  const body = mealBody(d);
  assert.equal(body.usualMealId, office._id);
  assert.deepEqual(body.items, office.items);
  assert.equal(mealBody({ ...d, mealId: "64b000000000000000000009" }).usualMealId, undefined, "an edit never counts a use");
});

test("the offered name is the items in one line, cut to the server's 60", () => {
  assert.equal(usual.usualNameFor([{ name: "poha" }, { name: "chai" }]), "Poha, chai");
  const long = usual.usualNameFor(Array.from({ length: 12 }, () => ({ name: "dal makhani" })));
  assert.ok(long.length <= 60);
  assert.ok(long.endsWith("…"));
});

test("own figure: the key snw-api takes, per-unit figures, and the row tagged Your figure", () => {
  assert.equal(usual.ownFigureKey("Gulab Jamun"), "gulab jamun");
  assert.equal(usual.ownFigureKey("!!!"), null);
  const row = { key: "k", name: "gulab jamun", foodId: null, source: "guess" as const, qty: 2, unit: "piece", grams: 80, kcal: 280 };
  assert.deepEqual(usual.ownFigureBody(row), { label: "gulab jamun", unit: "piece", grams: 40, kcalPerUnit: 140, nutrientsPerUnit: null }, "sent whole: no nutrients clears saved ones");
  assert.deepEqual(usual.ownFigureBody(row, { prot: 3_000 }).nutrientsPerUnit, { prot: 3_000 });
  assert.match(usual.ownFigureLine(row, false), /^140 kcal a piece, only for you/);
  assert.match(usual.ownFigureLine(row, true), /^••• kcal a piece/);
  const mine = usual.asOwnFigure(row, "gulab jamun");
  assert.equal(mine.source, "mine");
  assert.equal(mine.foodId, "mine:gulab jamun");
});

test("a row is tagged Your figure only once its figure is saved, and only if untouched since", () => {
  const row = { key: "k", name: "chai", foodId: "recipe:chai", source: "recipe" as const, qty: 1, unit: "cup", grams: 150, kcal: 120 };
  const other = { ...row, key: "o", name: "poha" };
  const tagged = usual.withOwnFigure([row, other], row, "chai");
  assert.equal(tagged[0].source, "mine");
  assert.equal(tagged[0].kcal, 120);
  assert.equal(tagged[1], other);
  const edited = { ...row, kcal: 90 };
  assert.deepEqual(usual.withOwnFigure([edited, other], row, "chai"), [edited, other], "a row edited before the save lands keeps its new value untagged");
  assert.deepEqual(usual.withOwnFigure([other], row, "chai"), [other], "a removed row stays removed");
});

test("a saved own figure is what reading the dish gives next time", () => {
  const table: FoodTable = {
    version: 1,
    foods: [{ id: "fdc:9", name: "Poha", kcal100: 130, p100: null, c100: null, f100: null, portions: [{ unit: "plate", grams: 150 }], source: "usda" }],
    aliases: {},
    portions: { plate: 150 },
  };
  const index = indexFoods(table);
  const [plain] = itemsFromParsed([{ name: "poha", qty: 1, unit: null }], index);
  assert.equal(plain.source, "usda");
  const [own] = itemsFromParsed([{ name: "poha", qty: 2, unit: null }], index, [{ key: "poha", label: "poha", unit: "plate", grams: 160, kcalPerUnit: 250, nutrientsPerUnit: null, updatedAt: "2026-12-28T00:00:00Z" }]);
  assert.equal(own.source, "mine");
  assert.equal(own.kcal, 500);
  assert.equal(own.grams, 320);
});
