// SNW-20: the on-device meal reader, run with a fake model (the simulator and the Mac have no
// Apple Intelligence). The fake does what the design asks of the model: one lookupFood call per
// item, the id it returned copied into foodId, a guess only on notFound.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fake, ROOT_DIR } from "../../test/node";
import { indexFoods } from "../api/data/findFood";
import type { FoodTable, MyFood } from "@snack-n-sweat/types";
import { guessCheck, guessCheckLine, itemsFromModel, lookupFood, MEAL_SCHEMA, parseReaderJson, readMeal, type LookupFood, type MealModel, type ReaderItem } from "./mealReader";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
const { draftProblem } = require("./draft") as typeof import("./draft");

// The checked-in food table, as GET /foods serves it to the phone.
const file = JSON.parse(readFileSync(join(ROOT_DIR, "..", "snw-api", "src", "data", "foods.v2.json"), "utf8")) as FoodTable;
const index = indexFoods({ version: file.version, nutrients: file.nutrients, foods: file.foods, aliases: file.aliases, portions: file.portions });

type Said = Omit<ReaderItem, "foodId" | "guessKcal"> & { lookup?: string; guess?: number };

/** A model that reads `text` as `said`, calling the tool the way the instructions ask. */
const fakeModel = (said: Said[] | ((text: string) => Said[]), opts: { available?: boolean; calls?: { name: string; grams: number; answer: string }[] } = {}): MealModel => ({
  available: async () => opts.available ?? true,
  read: async (text: string, tool: LookupFood) =>
    (typeof said === "function" ? said(text) : said).map((s) => {
      const answer = tool({ name: s.lookup ?? s.name, grams: s.grams });
      opts.calls?.push({ name: s.lookup ?? s.name, grams: s.grams, answer });
      const id = answer.startsWith("found |") ? answer.split(" | ")[1] : "";
      return { name: s.name, quantity: s.quantity, unit: s.unit, grams: s.grams, foodId: id, guessKcal: id ? 0 : s.guess ?? 0 };
    }),
});

const REPORT = "150gm of high protein museli with 150ml milk";
const rows = (items: { name: string; qty: number; unit: string; grams: number; kcal: number; source: string; unmatched?: boolean }[]) =>
  items.map((r) => [r.name, r.qty, r.unit, r.grams, r.kcal, r.source, r.unmatched ?? false]);

test("the report's text end to end: the model reads muesli and milk, the table gives the kcal", async () => {
  const calls: { name: string; grams: number; answer: string }[] = [];
  const model = fakeModel([
    { name: "high protein muesli", lookup: "muesli", quantity: 150, unit: "g", grams: 150 },
    { name: "milk", quantity: 150, unit: "ml", grams: 150 },
  ], { calls });
  const read = await readMeal(REPORT, { model, enabled: true, index });
  assert.equal(read.parser, "model");
  assert.deepEqual(rows(read.items), [
    ["high protein muesli", 150, "g", 150, 528, "usda", false],
    ["milk", 150, "ml", 150, 92, "usda", false],
  ]);
  assert.deepEqual(calls.map((c) => c.answer), [
    "found | fdc:169075 | Cereals ready-to-eat, ALPEN | 352 kcal per 100 g | 528 kcal for 150 g | usda",
    "found | fdc:2705385 | Milk, whole | 61 kcal per 100 g | 92 kcal for 150 g | usda",
  ]);
  assert.equal(draftProblem(read), null, "both rows can be saved");
});

test("the report's text where the model can't run: two rows, 150 g and 150 ml, the muesli to pick", async () => {
  for (const [model, enabled, why] of [[null, true, "unavailable"], [fakeModel([], { available: false }), true, "unavailable"], [fakeModel([]), false, "off"]] as const) {
    const read = await readMeal(REPORT, { model, enabled, index });
    assert.equal(read.parser, "rules");
    assert.equal(read.fallback, why);
    assert.deepEqual(rows(read.items), [
      ["high protein museli", 150, "g", 150, 0, "guess", true],
      ["milk", 150, "ml", 150, 92, "usda", false],
    ]);
  }
  const plain = await readMeal("150 g museli, 150 ml milk", { model: null, enabled: true, index });
  assert.deepEqual(rows(plain.items), [["museli", 150, "g", 150, 528, "usda", false], ["milk", 150, "ml", 150, 92, "usda", false]]);
});

test("a model that fails, hangs or answers nothing leaves the meal to the rule parser", async () => {
  const broken: MealModel = { available: async () => true, read: async () => { throw Object.assign(new Error("guardrail"), { code: "GUARDRAIL_VIOLATION" }); } };
  assert.equal((await readMeal("2 roti", { model: broken, enabled: true, index })).fallback, "error");
  let aborted = false;
  const slow: MealModel = {
    available: async () => true,
    read: (_t, _l, signal) => new Promise((resolve) => { signal.addEventListener("abort", () => { aborted = true; resolve([]); }); }),
  };
  const late = await readMeal("2 roti", { model: slow, enabled: true, index, timeoutMs: 20 });
  assert.deepEqual([late.parser, late.fallback, late.items.map((i) => i.name)], ["rules", "timeout", ["roti"]]);
  assert.equal(aborted, true, "the model's call is cancelled, not left running");
  const stuck: MealModel = { available: () => new Promise(() => {}), read: async () => [] };
  assert.equal((await readMeal("2 roti", { model: stuck, enabled: true, index, timeoutMs: 20 })).fallback, "timeout");
  assert.equal((await readMeal("2 roti", { model: fakeModel([]), enabled: true, index })).fallback, "empty");
});

test("the app works out every table kcal itself: the model's grams only, never its arithmetic or made-up ids", () => {
  const out = itemsFromModel([
    { name: "roti", quantity: 2, unit: "piece", grams: 80, foodId: "fdc:2707713", guessKcal: 999 },
    { name: "rice", quantity: 1, unit: "plate", grams: 150, foodId: "fdc:999999999", guessKcal: 400 },
  ], index);
  assert.deepEqual(rows(out), [["roti", 2, "piece", 80, 239, "usda", false], ["rice", 1, "plate", 150, 194, "usda", false]]);
});

test("grams under half or over double the usual portion become the usual portion, flagged", () => {
  const [big] = itemsFromModel([{ name: "roti", quantity: 2, unit: "piece", grams: 400, foodId: "fdc:2707713", guessKcal: 0 }], index);
  assert.deepEqual([big.grams, big.portionChecked], [80, true]);
  const [fine] = itemsFromModel([{ name: "roti", quantity: 2, unit: "piece", grams: 100, foodId: "fdc:2707713", guessKcal: 0 }], index);
  assert.deepEqual([fine.grams, fine.portionChecked], [100, undefined]);
  // A unit the food has no portion for: the model's grams beat the table's unit default.
  const [cup] = itemsFromModel([{ name: "maggi", quantity: 1, unit: "cup", grams: 180, foodId: "recipe:maggi", guessKcal: 0 }], index);
  assert.deepEqual([cup.grams, cup.portionChecked, cup.portionGuessed], [180, undefined, undefined]);
});

test("a dish the table lacks keeps the model's estimate as a Rough guess, flagged when far off for its kind", async () => {
  const model = fakeModel([
    { name: "thukpa", quantity: 1, unit: "bowl", grams: 300, guess: 330 },
    { name: "kashmiri kahwa", quantity: 1, unit: "cup", grams: 150, guess: 900 },
    { name: "mystery thing", quantity: 1, unit: "piece", grams: 50, guess: 0 },
  ]);
  const read = await readMeal("thukpa, kashmiri kahwa and a mystery thing", { model, enabled: true, index });
  assert.deepEqual(rows(read.items), [
    ["thukpa", 1, "bowl", 300, 330, "guess", false],
    ["kashmiri kahwa", 1, "cup", 150, 900, "guess", false],
    ["mystery thing", 1, "piece", 0, 0, "guess", true],
  ]);
  assert.equal(guessCheck(read.items[0]), null);
  assert.deepEqual(guessCheck({ ...read.items[1], name: "kahwa tea" }), { kind: "a drink", way: "high" });
  assert.deepEqual(guessCheck({ source: "guess", name: "kashmiri kahwa", unit: "cup", grams: 150, kcal: 450 }), { kind: "a drink", way: "high" });
  assert.equal(guessCheckLine({ kind: "a drink", way: "high" }), "Rough guess looks high for a drink, check the kcal");
  assert.deepEqual(guessCheck({ source: "guess", name: "gajar halwa", unit: "katori", grams: 150, kcal: 40 }), { kind: "a sweet", way: "low" });
  assert.deepEqual(guessCheck({ source: "guess", name: "thali", unit: "plate", grams: 100, kcal: 2000 }), { kind: "a dish", way: "high" });
  assert.equal(guessCheck({ source: "usda", name: "tea", unit: "cup", grams: 100, kcal: 2000 }), null, "only guesses are checked");
});

test("a Rough guess or a dish the list lacks, corrected by hand, is kept as Your figure", () => {
  const { asOwnFigure, ownFigureBody, ownFigureKey } = require("./usual") as typeof import("./usual");
  const guess = { key: "k1", name: "thukpa", foodId: null, source: "guess" as const, qty: 1, unit: "bowl", grams: 300, kcal: 280 };
  const key = ownFigureKey(guess.name) as string;
  assert.deepEqual(ownFigureBody(guess), { label: "thukpa", unit: "bowl", grams: 300, kcalPerUnit: 280, nutrientsPerUnit: null });
  assert.deepEqual([asOwnFigure(guess, key).source, asOwnFigure(guess, key).foodId], ["mine", "mine:thukpa"]);
  // The report's muesli, typed as 570 kcal for its 150 g: next time the rule path finds it.
  const typed = { key: "k2", name: "high protein museli", foodId: null, source: "guess" as const, qty: 150, unit: "g", grams: 150, kcal: 570 };
  const body = ownFigureBody(typed);
  const mine: MyFood[] = [{ key: ownFigureKey(typed.name) as string, ...body } as unknown as MyFood];
  assert.match(lookupFood(index, mine)({ name: "high protein museli", grams: 150 }), /^found \| mine:high protein museli/);
});

test("a combined dish the model left whole is split as the rule path splits it; an own figure is used", () => {
  const mine: MyFood[] = [{ key: "office poha", label: "office poha", unit: "plate", grams: 200, kcalPerUnit: 310 } as MyFood];
  const out = itemsFromModel([
    { name: "rajma chawal", quantity: 1, unit: "plate", grams: 350, foodId: "", guessKcal: 0 },
    { name: "office poha", quantity: 2, unit: "plate", grams: 400, foodId: "mine:office poha", guessKcal: 0 },
  ], index, mine);
  assert.deepEqual(out.map((r) => [r.name, r.source]), [["rajma", "recipe"], ["rice", "usda"], ["office poha", "mine"]]);
  assert.deepEqual([out[2].qty, out[2].kcal], [2, 620]);
  assert.match(lookupFood(index, mine)({ name: "office poha", grams: 200 }), /^found \| mine:office poha \| office poha \| 310 kcal a plate/);
  assert.equal(lookupFood(index)({ name: "rajma chawal", grams: 300 }), "combined dish: list these as separate items: rajma, rice");
  assert.equal(lookupFood(index)({ name: "unicorn cake", grams: 100 }), "notFound");
});

test("the model's answer is checked, not trusted: junk is dropped, numbers coerced, 20 items at most", () => {
  assert.deepEqual(parseReaderJson(undefined), []);
  assert.deepEqual(parseReaderJson("not json"), []);
  assert.deepEqual(parseReaderJson('{"items": "x"}'), []);
  const many = JSON.stringify({ items: Array.from({ length: 30 }, (_, i) => ({ name: `Dish ${i}`, quantity: "2", unit: "Bowl", grams: 100.4, foodId: 7, guessKcal: null })) });
  const parsed = parseReaderJson(many);
  assert.equal(parsed.length, 20);
  assert.deepEqual(parsed[0], { name: "dish 0", quantity: 2, unit: "bowl", grams: 100, foodId: "", guessKcal: 0 });
  assert.deepEqual(parseReaderJson('{"items":[{"name":"  "},null,{"name":"chai","quantity":1,"unit":"cup","grams":150,"foodId":"recipe:masala-chai","guessKcal":0}]}').map((i) => i.name), ["chai"]);
  assert.equal(MEAL_SCHEMA.properties.items.maxItems, 20);
});

test("Hinglish and mixes: units the model names are kept, odd ones become a serving", () => {
  const out = itemsFromModel([
    { name: "maggi", quantity: 1, unit: "bowl", grams: 250, foodId: "recipe:maggi", guessKcal: 0 },
    { name: "chai", quantity: 200, unit: "ml", grams: 200, foodId: "recipe:masala-chai", guessKcal: 0 },
    { name: "roti", quantity: 2, unit: "chapati", grams: 80, foodId: "fdc:2707713", guessKcal: 0 },
  ], index);
  assert.deepEqual(out.map((r) => [r.name, r.qty, r.unit, r.grams]), [["maggi", 1, "bowl", 250], ["chai", 200, "ml", 200], ["roti", 2, "piece", 80]]);
});

test("one 5 s budget covers asking the model and reading with it", async () => {
  const after = <T>(ms: number, v: T) => new Promise<T>((resolve) => setTimeout(() => resolve(v), ms));
  let aborted = false;
  const model: MealModel = {
    available: () => after(60, true),
    read: (_t, _l, signal) => {
      signal.addEventListener("abort", () => { aborted = true; });
      return after(60, [{ name: "roti", quantity: 2, unit: "piece", grams: 80, foodId: "", guessKcal: 0 }]);
    },
  };
  const slow = await readMeal("2 roti", { model, enabled: true, index, timeoutMs: 100 });
  assert.deepEqual([slow.parser, slow.fallback], ["rules", "timeout"], "60 ms + 60 ms is over the 100 ms budget");
  assert.equal(aborted, true);
  const quick = await readMeal("2 roti", { model: { ...model, available: () => after(5, true) }, enabled: true, index, timeoutMs: 100 });
  assert.equal(quick.parser, "model");
});
