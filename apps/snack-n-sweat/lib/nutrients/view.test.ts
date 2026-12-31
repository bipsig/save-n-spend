import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fake, ROOT_DIR } from "../../test/node";
import type { DayNutrients, Food, FoodTable, Meal, MealItem } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
fake("@/lib/api/client", { request: async () => ({ status: 200, data: null }) });
const h = require("../format/health") as typeof import("../format/health");
const v = require("./view") as typeof import("./view");
const { NUTRIENT, NUTRIENTS, NUTRIENT_COUNT, SECTIONS } = require("./list") as typeof import("./list");
const { indexFoods } = require("../api/data/findFood") as typeof import("../api/data/findFood");
const { needsCheck } = require("../tables") as typeof import("../tables");
const { withQueued } = require("../pendingDay") as typeof import("../pendingDay");
const { withEntry } = require("../outbox") as typeof import("../outbox");
type OutboxItem = import("../outbox").OutboxItem;

const P = NUTRIENT.prot;
const NA = NUTRIENT.na;

test("a nutrient amount reads in its unit with its decimals, no trailing zero, Indian grouping", () => {
  assert.equal(h.nutrientText(32_400, P, false), "32.4\u00a0g");
  assert.equal(h.nutrientText(78_000, P, false), "78\u00a0g");
  assert.equal(h.nutrientText(188_340, P, false), "188\u00a0g", "100 and up in whole units");
  assert.equal(h.nutrientText(1_840_400, NA, false), "1,840\u00a0mg");
  assert.equal(h.nutrientText(120_000_000, NA, false), "1,20,000\u00a0mg");
  assert.equal(h.nutrientText(20, NUTRIENT.vd, false), "< 0.1\u00a0µg", "a trace isn't shown as 0");
  assert.equal(h.nutrientText(0, NUTRIENT.sug, false), "0\u00a0g", "a known 0 is 0");
  assert.equal(h.nutrientText(28_000, P, false, true), "at least 28\u00a0g");
  assert.equal(h.nutrientText(400, NUTRIENT.b2, false), "0.4\u00a0mg");
});

test("privacy mode masks every nutrient figure and target, and keeps the words", () => {
  assert.equal(h.nutrientText(32_400, P, true), "••\u00a0g");
  assert.equal(h.nutrientText(28_000, P, true, true), "at least ••\u00a0g");
  assert.equal(h.nutrientOfText(62_000, 120_000, P, true), "•• of ••\u00a0g");
  assert.equal(h.nutrientLeftText(58_000, P, true), "••\u00a0g left");
  assert.equal(h.nutrientLeftText(-12_000, P, true), "••\u00a0g left", "masked doesn't say over or left by itself");
  assert.equal(h.nutrientSpoken(28_000, P, true, true), "Hidden");
  assert.equal(v.barShare(62_000, 120_000, true), 0, "an empty bar while masked");
  assert.equal(v.figureText({ state: "known", value: 9040 }, "prot", true), "••\u00a0g");
});

test("a target reads in words, left or over, never a sign, and partial stays true", () => {
  assert.equal(h.nutrientOfText(62_000, 120_000, P, false), "62 of 120\u00a0g");
  assert.equal(h.nutrientLeftText(58_000, P, false), "58\u00a0g left");
  assert.equal(h.nutrientLeftText(-12_000, P, false), "12\u00a0g over");
  assert.equal(h.nutrientLeftText(58_000, P, false, true), "at most 58\u00a0g left");
  assert.equal(h.nutrientLeftText(-12_000, P, false, true), "at least 12\u00a0g over");
  assert.equal(v.barShare(150_000, 120_000, false), 1, "full, the same colour, over the target");
  assert.equal(v.barShare(60_000, 120_000, false), 0.5);
});

test("VoiceOver reads the unit as a word", () => {
  assert.equal(h.nutrientSpoken(28_000, P, false, true), "at least 28 grams");
  assert.equal(h.nutrientSpoken(512_000, NA, false), "512 milligrams");
  assert.equal(h.nutrientSpoken(20, NUTRIENT.vd, false), "under 0.1 micrograms");
});

test("VoiceOver says the singular for exactly 1: 1 gram, 1 milligram, never 1 grams", () => {
  assert.equal(h.nutrientSpoken(1_000, P, false), "1 gram");
  assert.equal(h.nutrientSpoken(1_000, NA, false), "1 milligram");
  assert.equal(h.nutrientSpoken(1_000, P, false, true), "at least 1 gram");
  assert.equal(h.nutrientSpoken(1_000, NUTRIENT.vd, false), "1 microgram");
  assert.equal(h.nutrientSpoken(1_500, P, false), "1.5 grams");
  assert.equal(h.nutrientSpoken(0, P, false), "0 grams");
});

test("not known is never 0: no figure reads Not tracked, a partial one at least", () => {
  assert.deepEqual(v.figureOf({}, {}, "prot"), { state: "none", value: 0 });
  assert.equal(v.figureText(v.figureOf({}, { prot: 1 }, "prot"), "prot", false), "Not tracked");
  assert.equal(v.figureText(v.figureOf({ prot: 28_000 }, { prot: 1 }, "prot"), "prot", false), "at least 28\u00a0g");
  assert.equal(v.figureText(v.figureOf({ sug: 0 }, {}, "sug"), "sug", false), "0\u00a0g");
});

test("Today lists protein, carbs and fat, then nutrients with a target, Main first, at most 6", () => {
  assert.deepEqual(v.todayKeys({}), ["prot", "carb", "fat"]);
  assert.deepEqual(v.todayKeys({ vc: 1, fib: 1, prot: 1 }), ["prot", "carb", "fat", "fib", "vc"]);
  assert.deepEqual(v.todayKeys({ fib: 1, sug: 1, na: 1, chol: 1, ca: 1 }), ["prot", "carb", "fat", "fib", "sug", "na"]);
});

const item = (over: Partial<MealItem> = {}): MealItem => ({ name: "roti", foodId: "fdc:1", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 238, ...over });
const meal = (id: string, nutrients: Meal["nutrients"], items: MealItem[] = [item({ nutrients: { n: { prot: 9040 } } })]): Meal => ({
  _id: id, day: "2026-12-30", eatenAt: "2026-12-30T07:00:00.000Z", slot: "lunch", text: null, parser: "rules", items, kcal: 238, nutrients, clientId: `c-${id}-xyz`, createdAt: "", updatedAt: "",
});

test("a meal is tracked, partly tracked or not; before nutrients counts as not tracked", () => {
  assert.equal(v.mealTracking(meal("a", { n: { prot: 9040 }, miss: {} })), "tracked");
  assert.equal(v.mealTracking(meal("b", { n: { prot: 9040 }, miss: { prot: 1 } })), "partly");
  assert.equal(v.mealTracking(meal("c", null, [item()])), "untracked", "saved before batch 1");
  assert.equal(v.mealTracking({ items: [item()] }), "untracked", "a reply from a server before nutrients");
  assert.equal(v.mealTracking(meal("d", { n: {}, miss: { prot: 2 } })), "untracked", "every item a guess");
  assert.equal(v.dayTrackingLine([meal("a", { n: { prot: 1 }, miss: {} })]), null);
  assert.equal(v.dayTrackingLine([meal("c", null, [item()]), meal("b", { n: { prot: 1 }, miss: { na: 1 } })]), "1 meal not tracked · 1 meal partly tracked");
  assert.equal(v.dayTrackingLine([meal("c", null, [item()]), meal("e", null, [item()])]), "2 meals not tracked");
  assert.equal(v.dayMissLine({ prot: 2 }, "prot"), "Not known for 2 meals");
  assert.equal(v.dayMissLine({}, "prot"), null);
});

// A v2-shaped table with one food: 11.3\u00a0g protein, 512\u00a0mg sodium per 100 g, the rest not known.
const roti: Food = { id: "fdc:1", name: "Bread, chapati or roti", kcal100: 297, n: NUTRIENTS.map((x) => ({ prot: 11.3, na: 512 }[x.key as string] ?? null)), portions: [{ unit: "piece", grams: 40 }], source: "usda" };
const table = (over: Partial<FoodTable> = {}): FoodTable => ({ version: 2, nutrients: [...NUTRIENTS], foods: [roti], aliases: {}, portions: {}, ...over });

test("the preview needs a v2 table in this app's order; without one nothing is shown", () => {
  const body = [item()];
  assert.equal(v.previewMeal(body, null), null);
  assert.equal(v.previewMeal(body, indexFoods(table({ version: 1, nutrients: undefined }))), null);
  assert.equal(v.previewMeal(body, indexFoods(table({ nutrients: [...NUTRIENTS].reverse() }))), null, "another order");
  const p = v.previewMeal([item(), item({ name: "mystery", foodId: null, source: "guess", kcal: 180 }), item({ kcal: 300 })], indexFoods(table()));
  assert.ok(p);
  assert.deepEqual(p.items.map((i) => i.nutrients), [{ n: { prot: 9040, na: 409_600 } }, { untracked: "guess" }, { untracked: "edited" }]);
  assert.equal(p.nutrients.n.prot, 9040);
  assert.equal(p.nutrients.miss.prot, 2);
  assert.equal(v.mealLine(p.nutrients, false), "At least 9\u00a0g protein", "carbs and fat aren't known, so they aren't shown");
  assert.equal(v.untrackedLine(p.items), "2 items not tracked");
});

test("a saved v1 food table is checked at once, a v2 one after a day", () => {
  const now = 10 * 86_400_000;
  assert.equal(needsCheck({ checkedAt: now - 1000, table: { version: 1 } }, now, 2), true);
  assert.equal(needsCheck({ checkedAt: now - 1000, table: { version: 2 } }, now, 2), false);
  assert.equal(needsCheck({ checkedAt: now - 86_400_000, table: { version: 2 } }, now, 2), true);
  assert.equal(needsCheck({ checkedAt: now - 1000, table: {} }, now), false, "the activity table has no minimum");
});

const served = (meals: Meal[], over: Partial<DayNutrients> = {}): DayNutrients => ({ n: { prot: 9040 }, miss: {}, meals: meals.length, trackedMeals: meals.length, targets: {}, ...over });

test("Today shows the server's day as it is, and folds again only when a delete or a queued meal changes the meals", () => {
  const a = meal("a", { n: { prot: 9040 }, miss: {} });
  const b = meal("b", { n: { prot: 1000 }, miss: {} }, [item({ nutrients: { n: { prot: 1000 } } })]);
  const day = served([a, b], { n: { prot: 10_040 } });
  assert.equal(v.shownDay(day, [a, b], [a, b]), day, "the server's own object");
  assert.equal(v.shownDay(undefined, [a], [a]), null, "a server before nutrients");
  assert.equal(v.shownDay(day, [a, b], [a])?.n.prot, 9040, "b in its undo window");
});

test("a queued meal adds the phone's preview to Today's card, and counts as not known without a v2 table", () => {
  const items = [{ kind: "meal" as const, body: { clientId: "q-meal-abcd", eatenAt: "2026-12-30T07:30:00.000Z", slot: "lunch" as const, parser: "rules" as const, text: null, items: [item()] } }]
    .reduce<OutboxItem[]>((all, e, i) => withEntry(all, e, `k${i}`, i)!, []);
  const a = meal("a", { n: { prot: 9040 }, miss: {} });
  const base = { date: "2026-12-30", kcal: { eaten: 238, target: null }, meals: [a], workouts: { today: 0, week: 0, goal: null }, weight: { latestG: null, day: null, change30dG: null }, water: { glasses: 0, goal: null } };
  const q = withQueued(base, [], items, "Asia/Kolkata");
  assert.equal(q.waitingInRing, 1);
  const withV2 = q.pendingMeals.map((m) => v.withPreview(m, indexFoods(table())));
  assert.deepEqual(v.shownDay(served([a]), [a], [a, ...withV2]), { n: { prot: 18_080, na: 409_600 }, miss: Object.fromEntries(NUTRIENTS.filter((x) => x.key !== "prot").map((x) => [x.key, x.key === "na" ? 1 : 2])), meals: 2, trackedMeals: 2 });
  const without = q.pendingMeals.map((m) => v.withPreview(m, null));
  const day = v.shownDay(served([a]), [a], [a, ...without]);
  assert.equal(day?.n.prot, 9040);
  assert.equal(day?.miss.prot, 1, "at least: the queued meal isn't known here");
});

test("a meal's line and lists name what's missing, never a 0", () => {
  const list = [
    item({ name: "dal makhani", nutrients: { n: { prot: 14_600, carb: 20_000, fat: 10_000 } } }),
    item({ name: "roti", nutrients: { n: { prot: 13_100, carb: 40_000, fat: 2_000, sug: 1_000 } } }),
    item({ name: "paneer tikka", source: "guess", foodId: null, nutrients: { untracked: "guess" } }),
  ];
  assert.equal(v.mealLine({ n: { prot: 32_400, carb: 78_000, fat: 18_200 }, miss: {} }, false), "32.4\u00a0g protein · 78\u00a0g carbs · 18.2\u00a0g fat");
  assert.equal(v.mealLine({ n: { prot: 12_000, carb: 48_000, fat: 9_000 }, miss: { prot: 1, carb: 1, fat: 1 } }, false), "At least 12\u00a0g protein · 48\u00a0g carbs · 9\u00a0g fat");
  assert.equal(v.mealLine({ n: { prot: 12_000 }, miss: {} }, true), "••\u00a0g protein");
  assert.equal(v.mealLine({ n: {}, miss: { prot: 2 } }, false), null);
  assert.equal(v.untrackedLine(list), "1 item not tracked");
  assert.equal(v.untrackedLine(list.slice(0, 2)), null);
  assert.equal(v.mealMissLine(list, "sug"), "Dal makhani has no sugars figure");
  assert.equal(v.mealMissLine([...list, item({ name: "rice", nutrients: { n: {} } })], "sug"), "2 items have no sugars figure");
  assert.equal(v.mealMissLine(list, "prot"), null);
  assert.equal(v.mealMissLine([item({ name: "rice", nutrients: { n: {} } })], "vc"), "Rice has no Vitamin C figure");
  const { gave, without } = v.itemsFor(list, "prot");
  assert.deepEqual(gave.map((g) => [g.item.name, g.value]), [["dal makhani", 14_600], ["roti", 13_100]]);
  assert.deepEqual(without, []);
  assert.equal(v.untrackedReason(list[2]), "Paneer tikka is a rough guess, so it has calories but no nutrients. Pick the dish from the list to track them.");
  assert.equal(v.untrackedReason(item({ nutrients: { untracked: "edited" } })), "Roti's calories were typed by hand, so its nutrients aren't worked out.");
  assert.equal(v.untrackedReason(item({ name: "poha", source: "mine", nutrients: { untracked: "noFigures" } })), "Your figure for poha has calories only.");
  assert.equal(v.untrackedReason(list[0]), null);
});

test("a meal's saved figures apply only while its items are unchanged", () => {
  const saved = [item({ nutrients: { n: { prot: 9040 } } }), item({ name: "dal" })];
  const draft = saved.map((i, k) => ({ ...i, key: `m:${k}` }));
  assert.equal(v.sameItems(saved, draft), true, "nutrients and the draft key don't count");
  assert.equal(v.sameItems(saved, [draft[0], { ...draft[1], kcal: 250 }]), false);
  assert.equal(v.sameItems(saved, [draft[1], draft[0]]), false);
  assert.equal(v.sameItems(saved, draft.slice(0, 1)), false);
});

test("a row with a target shows of, left and a bar; without one, the figure alone; not tracked has no bar", () => {
  assert.deepEqual(v.nutrientRow("prot", { prot: 62_000 }, {}, 120_000, false), { name: "Protein", value: "62 of 120\u00a0g", left: "58\u00a0g to go", bar: 62 / 120, label: "Protein, 62 grams, of 120 grams to reach, 58 grams to go" });
  assert.deepEqual(v.nutrientRow("carb", { carb: 188_000 }, { carb: 1 }, undefined, false), { name: "Carbs", value: "at least 188\u00a0g", left: null, bar: null, label: "Carbs, at least 188 grams" });
  assert.deepEqual(v.nutrientRow("prot", {}, { prot: 1 }, 120_000, false), { name: "Protein", value: "Not tracked", left: null, bar: null, label: "Protein, not tracked" });
  assert.deepEqual(v.nutrientRow("prot", { prot: 62_000 }, {}, 120_000, true), { name: "Protein", value: "•• of ••\u00a0g", left: "••\u00a0g to go", bar: 0, label: "Protein, Hidden" });
});

test("the full list has every nutrient once, and calories make it 34", () => {
  const keys = SECTIONS.flatMap((s) => s.keys);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual([...keys].sort(), NUTRIENTS.map((x) => x.key).sort());
  assert.equal(NUTRIENT_COUNT, 34);
});

test("a meal with no figures names one item in the singular", () => {
  assert.equal(v.noFiguresLine(1), "Nutrients not tracked for this item");
  assert.equal(v.noFiguresLine(2), "Nutrients not tracked for these items");
});

test("Day nutrients reads today through /day, and a saved /day from another day falls back to the dated read", () => {
  const today = "2026-12-30";
  assert.deepEqual(v.dayReads("2026-12-29", today, { error: null }), { today: null, dated: "/day?date=2026-12-29" });
  assert.deepEqual(v.dayReads(today, today, { error: null }), { today: "/day", dated: null }, "still loading: no second read");
  assert.deepEqual(v.dayReads(today, today, { data: { date: today }, error: null }), { today: "/day", dated: null });
  assert.deepEqual(v.dayReads(today, today, { data: { date: "2026-12-29" }, error: null }), { today: "/day", dated: "/day?date=2026-12-30" }, "offline over midnight");
  assert.deepEqual(v.dayReads(today, today, { error: "Can't reach the server" }), { today: "/day", dated: "/day?date=2026-12-30" }, "no saved /day at all");
});

test("rows stack at the accessibility text sizes", () => {
  assert.equal(v.stacks(1), false);
  assert.equal(v.stacks(1.235), false, "the largest size before the accessibility sizes");
  assert.equal(v.stacks(1.647), true);
  assert.equal(v.stacks(3.12), true);
});

// No advice (design 1, 16): no recommended amounts, no should, no judging a nutrient's amount.
test("nutrient copy gives no advice", () => {
  const BANNED = /\b(recommended|should|healthy|unhealthy|too much|too little|% ?DV|daily value|goal met|high in|low in)\b/i;
  const dir = (d: string) => readdirSync(join(ROOT_DIR, d)).map((f) => join(ROOT_DIR, d, f));
  const files = [...dir("lib/nutrients"), ...dir("components/nutrients"), join(ROOT_DIR, "app/(app)/day-nutrients.tsx"), join(ROOT_DIR, "app/(app)/nutrient-targets.tsx"), join(ROOT_DIR, "components/food/ItemEditSheet.tsx"), join(ROOT_DIR, "app/(app)/nutrient/[key].tsx"), join(ROOT_DIR, "components/progress/NutrientsView.tsx"), join(ROOT_DIR, "app/(app)/week-review.tsx"), join(ROOT_DIR, "lib/healthPdf.ts")].filter((f) => !f.endsWith(".test.ts"));
  assert.ok(files.length >= 4);
  assert.deepEqual(files.filter((f) => BANNED.test(readFileSync(f, "utf8"))), []);
});
