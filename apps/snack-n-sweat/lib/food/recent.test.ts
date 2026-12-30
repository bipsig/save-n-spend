import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";
import type { Meal, MealItem, UsualMeal } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
const recent = require("./recent") as typeof import("./recent");
const { mealSignature } = require("./signature") as typeof import("./signature");
const { mealBody, newDraft } = require("./draft") as typeof import("./draft");
const { slotFor } = require("./slot") as typeof import("./slot");

const item = (name: string, qty = 1, unit = "plate", kcal = 100): MealItem => ({ name, foodId: null, source: "guess", qty, unit, grams: 100, kcal });
let n = 0;
const meal = (items: MealItem[], eatenAt: string, over: Partial<Meal> = {}): Meal => {
  n += 1;
  return {
    _id: `64b0000000000000000000${String(n).padStart(2, "0")}`, day: eatenAt.slice(0, 10), eatenAt, slot: "breakfast", text: null, parser: "rules",
    items, kcal: items.reduce((s, i) => s + i.kcal, 0), clientId: `client-${n}`, createdAt: eatenAt, updatedAt: eatenAt, ...over,
  };
};

test("the same items in another order are the same meal; another quantity or dish isn't", () => {
  const a = mealSignature([item("Poha"), item("chai", 1, "cup")]);
  assert.equal(mealSignature([item("chai", 1, "cup"), item("poha")]), a, "order and case don't count");
  assert.equal(mealSignature([item("poha", 1, "plate", 999), item("Chai!", 1, "cup")]), a, "kcal and punctuation don't count");
  assert.notEqual(mealSignature([item("poha", 2), item("chai", 1, "cup")]), a);
  assert.notEqual(mealSignature([item("poha"), item("chai", 1, "glass")]), a);
  assert.notEqual(mealSignature([item("poha")]), a);
});

test("recent meals are newest first, one per signature, at most three", () => {
  const poha = [item("poha"), item("chai", 1, "cup")];
  const list = recent.recentMeals([
    meal(poha, "2026-12-26T03:00:00Z"),
    meal([item("rajma chawal"), item("curd", 1, "bowl")], "2026-12-28T07:00:00Z"),
    meal([...poha].reverse(), "2026-12-29T03:00:00Z"),
    meal([item("masala oats"), item("banana", 1, "piece")], "2026-12-27T03:00:00Z"),
    meal([item("dal"), item("rice")], "2026-12-25T14:00:00Z"),
  ], []);
  assert.deepEqual(list.map((m) => m.eatenAt), ["2026-12-29T03:00:00Z", "2026-12-28T07:00:00Z", "2026-12-27T03:00:00Z"]);
  assert.equal(recent.MAX_RECENT, 3);
});

test("a meal that matches a usual meal never shows as recent", () => {
  const office: Pick<UsualMeal, "items"> = { items: [item("roti", 2, "piece"), item("dal", 1, "bowl")] };
  const list = recent.recentMeals([
    meal([item("dal", 1, "bowl"), item("Roti", 2, "piece")], "2026-12-29T07:00:00Z", { parser: "usual" }),
    meal([item("poha")], "2026-12-28T03:00:00Z"),
  ], [office]);
  assert.deepEqual(list.map((m) => m.items[0].name), ["poha"]);
  assert.deepEqual(recent.recentMeals([], [office]), []);
});

test("a meal whose delete is in its undo window is left out, and the next one moves up", () => {
  const gone = meal([item("poha")], "2026-12-29T03:00:00Z");
  const kept = meal([item("idli", 3, "piece")], "2026-12-28T03:00:00Z");
  assert.deepEqual(recent.recentMeals([gone, kept], [], (m) => m._id === gone._id).map((m) => m._id), [kept._id]);
});

test("the row says the slot and the day; the kcal leaves VoiceOver's line when masked", () => {
  const today = "2026-12-30";
  assert.equal(recent.recentDay(today, today), "today");
  assert.equal(recent.recentDay("2026-12-29", today), "yesterday");
  assert.equal(recent.recentDay("2026-12-23", today), "Wed 23 Dec");
  const m = meal([item("poha", 1, "plate", 250), item("chai", 1, "cup", 90)], "2026-12-29T03:00:00Z");
  assert.equal(recent.recentWhen(m, today), "Breakfast · yesterday");
  assert.equal(recent.recentLabel(m, today, false), "Poha, chai. Breakfast, yesterday. About 340 kilocalories.");
  assert.equal(recent.recentLabel(m, today, true), "Poha, chai. Breakfast, yesterday.");
});

test("the read is the Food tab's own path, so the two share one saved copy", () => {
  assert.equal(recent.recentMealsPath("2026-12-30"), "/meals?from=2026-12-24&to=2026-12-30&limit=100");
});

test("a repeat is a new meal: fresh keys and clientId, eaten now, the slot from the time of day", () => {
  // 19:52 in Kolkata: the draft opened on dinner.
  const now = new Date("2026-12-30T14:22:00Z");
  const draft = { ...newDraft(slotFor(now, "Asia/Kolkata"), now), text: "half typed" };
  assert.equal(draft.slot, "dinner");
  const old = meal([item("poha"), item("chai", 1, "cup")], "2026-12-29T03:00:00Z", { text: "poha and chai", slot: "breakfast" });
  const d = recent.draftWithRecent(draft, old, now);
  assert.equal(d.slot, "dinner");
  assert.equal(d.eatenAt, now.toISOString());
  assert.notEqual(d.clientId, old.clientId);
  assert.notEqual(d.clientId, draft.clientId);
  assert.equal(d.mealId, undefined);
  assert.equal(d.usualMealId, undefined);
  assert.equal(d.text, "poha and chai");
  assert.equal(d.parser, "rules");
  assert.equal(new Set(d.items.map((i) => i.key)).size, 2);
  const body = mealBody(d);
  assert.equal(body.slot, "dinner");
  assert.deepEqual(body.items.map((i) => i.name), ["poha", "chai"]);
  assert.equal("usualMealId" in body, false);
  assert.equal(recent.draftWithRecent(draft, { ...old, parser: "usual" }, now).parser, "picker", "no usual meal to count a use of");
});
