import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";
import type { Highlight, HighlightsReply, NutrientDay, WeekReview } from "@snack-n-sweat/types";

// SNW-113 batch 2: Reach and Limit targets as the app words them (design sections 3 and 5).

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
fake("@/lib/api/client", { request: async () => ({ status: 200, data: null }) });
const t = require("./targets") as typeof import("./targets");
const v = require("./view") as typeof import("./view");
const avg = require("./average") as typeof import("./average");
const hl = require("../highlights") as typeof import("../highlights");
const pdf = require("../healthPdf") as typeof import("../healthPdf");
const { HELP_ITEMS } = require("../help") as typeof import("../help");
const { RELEASES } = require("../../data/releaseNotes") as typeof import("../../data/releaseNotes");
type HealthReport = import("../api/contract").HealthReport;

const NB = "\u00a0";
const g = (n: number) => n * 1000;
const TODAY = { finished: false } as const;
const PAST = { finished: true } as const;

test("kindOf: the server's kind, else the nutrient's default; a whole map stands in for a missing one", () => {
  assert.equal(t.kindOf("prot"), "reach");
  assert.equal(t.kindOf("na"), "limit");
  assert.equal(t.kindOf("ca", {}), "reach", "a target the map doesn't name reads its default");
  assert.equal(t.kindOf("prot", { prot: "limit" }), "limit");
  assert.equal(t.kindOf("carb", { carb: "reach" }), "reach");
  assert.equal(t.kindOf("prot", null), "reach");
  // S5: a cached reply from before the update has no kinds; the session's /me does.
  const reply: { targetKinds?: { prot: "limit" } } = {};
  const session = { nutrientTargetKinds: { prot: "limit" as const } };
  assert.equal(t.kindOf("prot", reply.targetKinds ?? session.nutrientTargetKinds), "limit");
});

test("the second body only when the session's /me carried kinds, even {}", () => {
  const targets = { prot: g(60), na: g(2000) };
  assert.deepEqual(t.targetsBody(targets, { prot: "limit", na: "limit", fib: "reach" }, true), { targets, kinds: { prot: "limit", na: "limit" } }, "a kind without a number is never sent");
  assert.deepEqual(t.targetsBody(targets, { prot: "limit" }, false), targets, "an older server gets the plain map");
  assert.deepEqual(t.targetsBody({}, {}, true), { targets: {}, kinds: {} });
  assert.equal(t.serverHasKinds({ nutrientTargetKinds: {} }), true);
  assert.equal(t.serverHasKinds({}), false);
  assert.equal(t.serverHasKinds(null), false);
  assert.deepEqual(t.withKind({ prot: "reach" }, "prot", "limit"), { prot: "limit" });
  assert.deepEqual(t.withKind({ prot: "reach", fib: "reach" }, "prot", null), { fib: "reach" }, "a removed target drops its kind");
});

test("the targets list: the kind's word under the number, and VoiceOver; masked keeps the kind", () => {
  assert.deepEqual([t.KIND_WORD.reach, t.KIND_WORD.limit], ["Reach", "Limit"]);
  assert.equal(t.targetLabel({ prot: g(60) }, { prot: "reach" }, "prot", false), "Protein target, 60 grams a day, to reach");
  assert.equal(t.targetLabel({ na: g(2000) }, { na: "limit" }, "na", false), "Sodium target, 2,000 milligrams a day, limit");
  assert.equal(t.targetLabel({ na: g(2000) }, { na: "limit" }, "na", true), "Sodium target, Hidden, limit");
  assert.equal(t.targetLabel({}, {}, "fib", false), "Fibre target, no target");
  assert.equal(t.TARGETS_INTRO, "Set a daily number for any nutrient you want to follow, and whether it's an amount to reach or a limit. Snack n Sweat doesn't suggest amounts.");
  assert.equal(t.kindLine("reach"), "Today shows how much is left to reach it. Snack n Sweat doesn't suggest amounts.");
  assert.equal(t.kindLine("limit"), "Today shows how much is left before it. Snack n Sweat doesn't suggest amounts.");
});

const row = (key: "prot" | "fib" | "na", value: number | undefined, target: number, masked: boolean, ctx: { kind: "reach" | "limit"; finished: boolean }, missing = false) =>
  v.nutrientRow(key, value === undefined ? {} : { [key]: value }, missing ? { [key]: 1 } : {}, target, masked, ctx);

test("Today, Reach: to go, then Reached; at most with a part not known; masked never says Reached", () => {
  const r = row("prot", g(42), g(60), false, { kind: "reach", ...TODAY });
  assert.deepEqual([r.value, r.left, r.bar], [`42 of 60${NB}g`, `18${NB}g to go`, 0.7]);
  assert.equal(r.label, "Protein, 42 grams, of 60 grams to reach, 18 grams to go");
  assert.equal(row("fib", g(24), g(25), false, { kind: "reach", ...TODAY }).label, "Fibre, 24 grams, of 25 grams to reach, 1 gram to go");
  const reached = row("fib", g(27), g(25), false, { kind: "reach", ...TODAY });
  assert.deepEqual([reached.left, reached.bar, reached.label], ["Reached", 1, "Fibre, 27 grams, of 25 grams to reach, reached"]);
  assert.equal(row("prot", g(60), g(60), false, { kind: "reach", ...TODAY }).left, "Reached", "at the target");
  assert.equal(row("prot", g(42), g(60), false, { kind: "reach", ...TODAY }, true).left, `at most 18${NB}g to go`);
  assert.equal(row("fib", g(27), g(25), false, { kind: "reach", ...TODAY }, true).left, "Reached", "partly known and over it: a missing part can only add");
  for (const value of [g(42), g(27), g(60)]) {
    const m = row("prot", value, g(60), true, { kind: "reach", ...TODAY });
    assert.deepEqual([m.value, m.left, m.bar, m.label], [`•• of ••${NB}g`, `••${NB}g to go`, 0, "Protein, Hidden"], "the same shape whatever the amount");
  }
});

test("Today, Limit: unchanged", () => {
  const r = row("na", g(1450), g(2000), false, { kind: "limit", ...TODAY });
  assert.deepEqual([r.left, r.label], [`550${NB}mg left`, `Sodium, 1,450 milligrams, of 2,000 milligrams, 550${NB}mg left`]);
  assert.equal(row("na", g(2240), g(2000), false, { kind: "limit", ...TODAY }).left, `240${NB}mg over`);
  assert.equal(row("na", g(1450), g(2000), false, { kind: "limit", ...TODAY }, true).left, `at most 550${NB}mg left`);
  assert.equal(row("na", g(2240), g(2000), false, { kind: "limit", ...TODAY }, true).left, `at least 240${NB}mg over`);
  assert.equal(row("na", g(2240), g(2000), true, { kind: "limit", ...TODAY }).left, `••${NB}mg left`);
  assert.equal(v.nutrientRow("na", { na: g(1450) }, {}, g(2000), false).left, `550${NB}mg left`, "no kind given: the nutrient's default");
});

test("a finished day (Q12): under or over your target, Reached for a Reach; masked keeps one shape", () => {
  assert.equal(row("prot", g(51), g(60), false, { kind: "reach", ...PAST }).left, `9${NB}g under your target`);
  assert.equal(row("prot", g(51), g(60), false, { kind: "reach", ...PAST }, true).left, `at most 9${NB}g under your target`);
  assert.equal(row("fib", g(26), g(25), false, { kind: "reach", ...PAST }).left, "Reached");
  assert.equal(row("na", g(1942), g(2000), false, { kind: "limit", ...PAST }).left, `58${NB}mg under your target`);
  assert.equal(row("na", g(2240), g(2000), false, { kind: "limit", ...PAST }).left, `240${NB}mg over your target`);
  assert.equal(row("na", g(1942), g(2000), false, { kind: "limit", ...PAST }, true).left, `at most 58${NB}mg under your target`);
  assert.equal(row("na", g(2240), g(2000), false, { kind: "limit", ...PAST }, true).left, `at least 240${NB}mg over your target`);
  assert.equal(row("prot", g(51), g(60), false, { kind: "reach", ...PAST }).label, "Protein, 51 grams, of 60 grams to reach, 9 grams under your target");
  assert.equal(row("na", g(2240), g(2000), false, { kind: "limit", ...PAST }).label, "Sodium, 2,240 milligrams, of 2,000 milligrams, 240 milligrams over your target");
  assert.equal(row("fib", g(26), g(25), true, { kind: "reach", ...PAST }).left, `••${NB}g under your target`);
  assert.equal(row("na", g(2240), g(2000), true, { kind: "limit", ...PAST }).left, `••${NB}mg under your target`);
  assert.equal(row("prot", undefined, g(60), false, { kind: "reach", ...PAST }).left, null, "not tracked: no line, no bar");
});

test("the nutrient page tile and the chart's VoiceOver summary carry the kind", () => {
  assert.equal(t.tileSub("reach"), "a day · reach");
  assert.equal(t.tileSub("limit"), "a day · limit");
  assert.equal(t.tileLabel("prot", g(60), "reach", false), "Your target, 60 grams a day, to reach");
  assert.equal(t.tileLabel("na", g(2000), "limit", false), "Your target, 2,000 milligrams a day, limit");
  assert.equal(t.tileLabel("na", g(2000), "limit", true), "Your target, Hidden, limit");
  const a = { value: g(52), tracked: 6, of: 7 };
  const r = { from: "2026-12-21", to: "2026-12-27" };
  assert.match(avg.chartSummary("prot", r, a, g(60), false, "reach"), /, target to reach 60 grams$/);
  assert.match(avg.chartSummary("na", r, a, g(2000), false, "limit"), /, limit 2,000 milligrams$/);
  assert.doesNotMatch(avg.chartSummary("na", r, a, g(2000), true, "limit"), /2,000/);
});

test("the weekly review row: reach 60 g, limit 2,000 mg, from the reply's kinds or the session's", () => {
  const days: NutrientDay[] = ["2026-12-21", "2026-12-22", "2026-12-23"].map((day) => ({ day, n: { prot: g(52), na: g(1880) }, miss: {}, meals: 2, untrackedMeals: 0 }));
  const review = (targetKinds?: Record<string, "reach" | "limit">) => ({
    from: "2026-12-21",
    week: { start: "2026-12-21", end: "2026-12-27" },
    nutrients: { days, targets: { prot: g(60), na: g(2000) }, ...(targetKinds ? { targetKinds } : {}) },
  }) as unknown as Pick<WeekReview, "nutrients" | "from" | "week">;
  const rows = avg.weekNutrients(review({ prot: "reach", na: "limit" }), false, null)!.rows;
  assert.deepEqual(rows.map((x) => x.target), [`reach 60${NB}g`, `limit 2,000${NB}mg`]);
  assert.match(rows[0].label, /, target to reach 60 grams$/);
  assert.match(rows[1].label, /, limit 2,000 milligrams$/);
  assert.deepEqual(avg.weekNutrients(review(), false, null, { prot: "limit" })!.rows.map((x) => x.target), [`limit 60${NB}g`, `limit 2,000${NB}mg`], "a saved reply with no kinds reads the session's");
  assert.deepEqual(avg.weekNutrients(review({ prot: "reach", na: "limit" }), true, null)!.rows.map((x) => x.target), [`reach ••${NB}g`, `limit ••${NB}mg`]);
});

test("the PDF: the kind's word in the card line and the Target column, and a note that names both", () => {
  const report: HealthReport = {
    range: { from: "2026-12-26", to: "2026-12-28" },
    goals: { kcalTarget: 2000, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null },
    streakDays: 3,
    days: ["2026-12-26", "2026-12-27", "2026-12-28"].map((day) => ({ day, eatenKcal: 1800, burnedKcal: null, workouts: 0, waterGlasses: null, weightG: null, nutrients: { n: { prot: g(52), na: g(1880) }, miss: {} } })),
    nutrientTargets: { prot: g(60), na: g(2000) },
    nutrientTargetKinds: { prot: "reach", na: "limit" },
  };
  const cards = Object.fromEntries(pdf.nutrientFigures(report).map((f) => [f.label, f.sub]));
  assert.match(cards["Protein a day"], / · reach 60\u00a0g$/);
  assert.match(cards["Sodium a day"], / · limit 2,000\u00a0mg$/);
  const table = Object.fromEntries(pdf.nutrientTableRows(report).map((r) => [r[0], r[3]]));
  assert.deepEqual([table.Protein, table.Sodium, table.Carbs], [`reach 60${NB}g`, `limit 2,000${NB}mg`, undefined]);
  const old = { ...report, nutrientTargetKinds: undefined };
  assert.equal(Object.fromEntries(pdf.nutrientTableRows(old).map((r) => [r[0], r[3]])).Sodium, `limit 2,000${NB}mg`, "an older server: the default");
  assert.equal(pdf.PDF_TARGET_NOTE, "Target: your current daily goal. Reach is an amount to get to, limit one to stay at or under.");
});

const run = (ruleId: "protein_run" | "fibre_run", key: string): Highlight => ({
  ruleId, key, rank: 60, title: ruleId === "protein_run" ? "Protein target reached {days} days in a row" : "Fibre target reached {days} days in a row",
  body: "Counted against your current protein target.", figures: { days: { kind: "days", value: 5 } },
  route: ruleId === "protein_run" ? "/progress?view=nutrients&key=prot" : "/progress?view=nutrients&key=fib", action: null,
});
const water: Highlight = { ruleId: "water_run", key: "water_run:2026-12-26:3", rank: 60, title: "Water goal reached {days} days in a row", body: null, figures: { days: { kind: "days", value: 3 } }, route: null, action: null };
const reply = (highlights: Highlight[]): HighlightsReply => ({ date: "2026-12-30", highlights, warmingUp: false });

test("Today keeps at most one nutrient run, the first left after the dismissed filter (S3)", () => {
  const fib = run("fibre_run", "fibre_run:reach:2026-12-20:10");
  const prot = run("protein_run", "protein_run:reach:2026-12-26:5");
  assert.deepEqual(hl.todayHighlights(reply([fib, prot, water]), "2026-12-30", {}, false).map((h) => h.key), [fib.key, water.key], "the second nutrient run gives its place");
  assert.deepEqual(hl.todayHighlights(reply([fib, prot, water]), "2026-12-30", { [fib.key]: "2026-12-30" }, false).map((h) => h.key), [prot.key, water.key], "a × on fibre leaves protein");
  assert.deepEqual(hl.todayHighlights(reply([prot, water]), "2026-12-30", {}, false).map((h) => h.key), [prot.key, water.key]);
});

test("linkOf takes only the protein and fibre routes into Nutrients", () => {
  assert.deepEqual(hl.linkOf("/progress?view=nutrients&key=prot"), { view: "nutrients", key: "prot" });
  assert.deepEqual(hl.linkOf("/progress?view=nutrients&key=fib"), { view: "nutrients", key: "fib" });
  assert.equal(hl.linkOf("/progress?view=nutrients&key=na"), null);
  assert.equal(hl.linkOf("/progress?view=nutrients"), null);
  assert.equal(hl.linkOf("/progress?view=nutrients&key=prot&x=1"), null);
  const shown = hl.shownHighlight(run("protein_run", "protein_run:reach:2026-12-26:5"), false)!;
  assert.deepEqual([shown.icon, shown.tint, shown.link], ["meal", "green", { view: "nutrients", key: "prot" }]);
  assert.match(shown.label, /Opens Progress\.$/);
});

test("the link's key picks the chip, even with Nutrients already open on another (S4)", () => {
  assert.equal(avg.linkedChip("nutrients", "fib"), "fib");
  assert.equal(avg.linkedChip("nutrients", "kcal"), null);
  assert.equal(avg.linkedChip("exercises", "fib"), null);
  assert.equal(avg.linkedChip("nutrients", undefined), null);
  const keys = avg.progressKeys({ prot: g(60) });
  assert.equal(avg.chipOf(keys, null, null), "prot", "nothing picked: protein");
  assert.equal(avg.chipOf(keys, { key: "na", at: 1 }, null), "na", "no link: the person's own pick");
  assert.equal(avg.chipOf(keys, { key: "na", at: 1 }, { key: "fib", at: 2 }), "fib", "a link after the pick wins, with the view already open");
  assert.equal(avg.chipOf(keys, { key: "na", at: 3 }, { key: "fib", at: 2 }), "na", "a tap after the link moves it again");
  assert.equal(avg.chipOf(keys, null, { key: "fib", at: 2 }), "fib", "a link into a view not open yet");
  assert.equal(avg.chipOf(keys, { key: "vc", at: 1 }, null), "prot", "a key not in the chips falls back to protein");
});

test("help explains Reach and Limit, and What's new says so", () => {
  const item = HELP_ITEMS.find((h) => h.question === "What do Reach and Limit mean on a nutrient target?");
  assert.equal(item?.answer, "A Reach target is an amount you want to get to in a day. Today shows how much is left to reach it, then that it's reached. A Limit is an amount you want to stay at or under. Today shows how much is left before it, then how far over. You pick which one when you set the target, and you can change it any time. Snack n Sweat doesn't suggest amounts.");
  const note = RELEASES.flatMap((r) => r.notes).find((n) => n.title === "Targets to reach.");
  assert.equal(note?.detail, "A nutrient target can now be an amount to reach, like protein, or a limit, like sodium. Pick one in Goals › Nutrient targets. Highlights on Today count the days you reached your protein or fibre target.");
});
