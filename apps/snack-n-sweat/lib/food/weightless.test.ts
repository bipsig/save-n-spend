// SNW-20 check B1: a dish typed without a weight ("ek bowl thukpa"), its kcal typed by hand, is
// saved with its unit's grams; a row the server would refuse is never saved or queued offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fake, ROOT_DIR } from "../../test/node";
import { indexFoods } from "../api/data/findFood";
import type { FoodTable, MealBody, MyFood } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
const sent: MealBody[] = [];
fake("@/store/outbox", { writeOrQueue: async (_key: string, entry: { body: MealBody }) => { sent.push(entry.body); return "queued"; } });
fake("@/lib/api/client", { request: async () => ({}) });
fake("@/lib/idempotency", { sendKeyed: async () => ({}), makeIdempotencyKey: () => "k-12345678" });
fake("@/lib/reminderSchedule", { replanReminders: async () => {} });
const { itemsFromParsed, portionLine, typedFigure, withGrams } = require("./items") as typeof import("./items");
const { parseMeal } = require("./ruleParser") as typeof import("./ruleParser");
const { draftProblem } = require("./draft") as typeof import("./draft");
const { offersOwnFigure, ownFigureBody, withOwnFigure } = require("./usual") as typeof import("./usual");
const { saveMeal } = require("./save") as typeof import("./save");

// The checked-in food table, as GET /foods serves it to the phone.
const file = JSON.parse(readFileSync(join(ROOT_DIR, "..", "snw-api", "src", "data", "foods.v2.json"), "utf8")) as FoodTable;
const index = indexFoods({ version: file.version, nutrients: file.nutrients, foods: file.foods, aliases: file.aliases, portions: file.portions });

test("a dish typed with no weight, its kcal typed, saves with its unit's grams, flagged, and so does its figure", () => {
  const [row] = itemsFromParsed(parseMeal("ek bowl thukpa"), index);
  assert.deepEqual([row.unmatched, row.unit, row.grams], [true, "bowl", 0]);
  const typed = typedFigure({ ...row, kcal: 300 }, index.table.portions);
  assert.deepEqual([typed.source, typed.foodId, typed.unmatched, typed.grams, typed.portionGuessed], ["guess", null, undefined, 150, true]);
  assert.equal(draftProblem({ items: [typed] }), null, "the server takes 1 g at least; this row has 150");
  assert.deepEqual(ownFigureBody(typed), { label: "thukpa", unit: "bowl", grams: null, kcalPerUnit: 300, nutrientsPerUnit: null }, "guessed grams are not kept as typed");
  // A figure kept with no grams (as 4b0dc8c9 saved thukpa) reads with its unit's grams too.
  const kept: MyFood = { key: "thukpa", label: "thukpa", unit: "bowl", grams: null, kcalPerUnit: 300, nutrientsPerUnit: null, updatedAt: "2027-01-02T09:00:00.000Z" };
  const again = itemsFromParsed(parseMeal("2 bowl thukpa"), index, [kept]);
  assert.deepEqual(again.map((r) => [r.foodId, portionLine(r), r.kcal, r.portionGuessed]), [["mine:thukpa", "2 bowls · 300 g", 600, true]]);
  assert.equal(draftProblem({ items: again }), null);
});

test("a row without grams is never saved or queued offline", async () => {
  const [row] = itemsFromParsed(parseMeal("ek bowl thukpa"), index);
  const weightless = { ...row, unmatched: undefined, source: "guess" as const, kcal: 300 };
  assert.equal(draftProblem({ items: [weightless] }), "Type the grams for thukpa");
  const draft = { clientId: "c-12345678", text: "ek bowl thukpa", slot: "lunch" as const, eatenAt: "2027-01-02T09:00:00.000Z", parser: "rules" as const, items: [weightless] };
  await assert.rejects(saveMeal(draft), /Type the grams for thukpa/);
  assert.equal(sent.length, 0, "nothing reached the queue");
  const fine = { ...draft, items: [typedFigure({ ...row, kcal: 300 }, index.table.portions)] };
  assert.deepEqual(await saveMeal(fine), { saved: false, queued: true });
  assert.equal(sent[0].items[0].grams, 150);
});

test("a guessed portion kept as Your figure stays a guess on the row and in the figure until grams are typed", () => {
  const [row] = itemsFromParsed(parseMeal("ek bowl thukpa"), index);
  const typed = typedFigure({ ...row, kcal: 300 }, index.table.portions);
  const [kept] = withOwnFigure([typed], typed, "thukpa");
  assert.deepEqual([kept.source, kept.portionGuessed], ["mine", true], "the row still says Portion guessed");
  // The figure is kcal only, so a weight of it later is scaled by the bowl's default, flagged.
  const body = ownFigureBody(kept);
  const figure: MyFood = { key: "thukpa", ...body, grams: body.grams ?? null, nutrientsPerUnit: body.nutrientsPerUnit ?? null, updatedAt: "2027-01-02T10:00:00.000Z" };
  assert.equal(figure.grams, null);
  const byWeight = itemsFromParsed(parseMeal("300 g thukpa"), index, [figure]);
  assert.deepEqual(byWeight.map((r) => [portionLine(r), r.kcal, r.portionGuessed]), [["300 g", 600, true]]);
  // Grams typed for it clear the guess, the sheet offers to keep them, and the figure then has them.
  const weighed = withGrams(kept, 220, index);
  assert.equal(weighed.portionGuessed, undefined);
  assert.equal(offersOwnFigure(kept, weighed, { kcal: false, grams: true }), true);
  assert.equal(offersOwnFigure(kept, weighed, { kcal: false, grams: false }), false);
  assert.equal(ownFigureBody(weighed).grams, 220);
});
