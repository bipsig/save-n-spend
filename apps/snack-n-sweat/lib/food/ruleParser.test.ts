import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_TEXT, parseMeal, parsePiece } from "./ruleParser";

const names = (text: string) => parseMeal(text).map((i) => i.name);

// The 20 made-up meals of the feasibility test (feasibility.md C), split as snw-api's
// findFood test expects the rule parser to split them.
const MEALS: [string, string[]][] = [
  ["2 rotis with dal makhani and half plate rice", ["rotis", "dal makhani", "rice"]],
  ["masala dosa and filter coffee", ["masala dosa", "filter coffee"]],
  ["3 idli with sambar and coconut chutney", ["idli", "sambar", "coconut chutney"]],
  ["1 plate chicken biryani and raita", ["chicken biryani", "raita"]],
  ["poha with a cup of chai", ["poha", "chai"]],
  ["aloo paratha 2 with curd", ["aloo paratha", "curd"]],
  ["rajma chawal one plate", ["rajma chawal"]],
  ["2 boiled eggs and 2 slices brown bread toast", ["boiled eggs", "brown bread toast"]],
  ["chole bhature", ["chole bhature"]],
  ["paneer butter masala with 2 butter naan", ["paneer butter masala", "butter naan"]],
  ["ek bowl maggi aur ek glass nimbu pani", ["maggi", "nimbu pani"]],
  ["upma and banana", ["upma", "banana"]],
  ["1 samosa aur chai", ["samosa", "chai"]],
  ["khichdi with papad and pickle", ["khichdi", "papad", "pickle"]],
  ["fish curry rice", ["fish curry rice"]],
  ["2 aloo tikki", ["aloo tikki"]],
  ["1 bowl oats with milk and an apple", ["oats", "milk", "apple"]],
  ["palak paneer, 3 chapati and salad", ["palak paneer", "chapati", "salad"]],
  ["mutton curry with 2 roti", ["mutton curry", "roti"]],
  ["1 glass lassi and 2 gulab jamun", ["lassi", "gulab jamun"]],
];

test("the 20 sample meals split into the 41 items the food search is tested on", () => {
  for (const [text, want] of MEALS) assert.deepEqual(names(text), want, text);
  assert.equal(MEALS.flatMap(([t]) => parseMeal(t)).length, 41);
});

test("quantities and units, leading or trailing, digits or words", () => {
  assert.deepEqual(parsePiece("2 rotis"), { name: "rotis", qty: 2, unit: null });
  assert.deepEqual(parsePiece("half plate rice"), { name: "rice", qty: 0.5, unit: "plate" });
  assert.deepEqual(parsePiece("a cup of chai"), { name: "chai", qty: 1, unit: "cup" });
  assert.deepEqual(parsePiece("aloo paratha 2"), { name: "aloo paratha", qty: 2, unit: null });
  assert.deepEqual(parsePiece("rajma chawal one plate"), { name: "rajma chawal", qty: 1, unit: "plate" });
  assert.deepEqual(parsePiece("2 slices brown bread toast"), { name: "brown bread toast", qty: 2, unit: "slice" });
  assert.deepEqual(parsePiece("do glass lassi"), { name: "lassi", qty: 2, unit: "glass" });
  assert.deepEqual(parsePiece("1.5 katori dal"), { name: "dal", qty: 1.5, unit: "katori" });
  assert.deepEqual(parsePiece("1/2 bowl curd"), { name: "curd", qty: 0.5, unit: "bowl" });
  assert.deepEqual(parsePiece("2roti"), { name: "roti", qty: 2, unit: null });
});

test("SNW-226: the report's text gives two rows, 150 g and 150 ml, with the unit out of the name", () => {
  assert.deepEqual(parseMeal("150gm of high protein museli with 150ml milk"), [
    { name: "high protein museli", qty: 150, unit: "g" },
    { name: "milk", qty: 150, unit: "ml" },
  ]);
});

test("SNW-226: every spelling of grams, kilos, ml and litres, leading or trailing", () => {
  const cases: [string, number, string][] = [
    ["150 g oats", 150, "g"], ["150g oats", 150, "g"], ["150 gm oats", 150, "g"], ["150 gms oats", 150, "g"],
    ["150 gr oats", 150, "g"], ["150 gram oats", 150, "g"], ["150 grams of oats", 150, "g"],
    ["1.5kg oats", 1500, "g"], ["2 kgs oats", 2000, "g"], ["1 kilo oats", 1000, "g"], ["half kg oats", 500, "g"], ["0.3 kg oats", 300, "g"],
    ["200ml oats", 200, "ml"], ["200 mls oats", 200, "ml"], ["200 millilitre oats", 200, "ml"], ["200 milliliters oats", 200, "ml"],
    ["1 l oats", 1000, "ml"], ["1 ltr oats", 1000, "ml"], ["1 litre oats", 1000, "ml"], ["1.5 liters oats", 1500, "ml"],
    ["oats 150 g", 150, "g"], ["oats 200ml", 200, "ml"], ["ek kilo oats", 1000, "g"],
  ];
  for (const [text, qty, unit] of cases) assert.deepEqual(parsePiece(text), { name: "oats", qty, unit }, text);
});

test("SNW-226: a weight needs a number, so gram the pulse stays a food; mixes keep their own units", () => {
  assert.deepEqual(parseMeal("gram flour chilla"), [{ name: "gram flour chilla", qty: 1, unit: null }]);
  assert.deepEqual(parseMeal("black gram dal"), [{ name: "black gram dal", qty: 1, unit: null }]);
  assert.deepEqual(parseMeal("2 cups chai and 150g poha"), [{ name: "chai", qty: 2, unit: "cup" }, { name: "poha", qty: 150, unit: "g" }]);
  assert.deepEqual(parseMeal("2 roti aur 100 gms dahi"), [{ name: "roti", qty: 2, unit: null }, { name: "dahi", qty: 100, unit: "g" }]);
  assert.deepEqual(parseMeal("3 pieces paneer tikka, 1 litre chaas"), [{ name: "paneer tikka", qty: 3, unit: "piece" }, { name: "chaas", qty: 1000, unit: "ml" }]);
  assert.equal(parsePiece("150 g"), null);
  assert.equal(parsePiece("ml"), null);
});

test("no item without a food name; nothing past 300 characters or 20 items", () => {
  assert.equal(parsePiece("2"), null);
  assert.equal(parsePiece("plate"), null);
  assert.deepEqual(parseMeal(" , and , "), []);
  assert.equal(parseMeal(`${"x".repeat(MAX_TEXT)} and samosa`).some((i) => i.name === "samosa"), false);
  assert.equal(parseMeal(Array.from({ length: 30 }, (_, i) => `food${i}`).join(", ")).length, 20);
});
