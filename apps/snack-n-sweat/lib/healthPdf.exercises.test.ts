import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "crypto";
import { fake } from "../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });
fake("expo-file-system/legacy", { cacheDirectory: "/cache/", documentDirectory: "/docs/" });
fake("expo-constants", { default: { expoConfig: {} } });
fake("expo-sharing", { isAvailableAsync: async () => true, shareAsync: async () => {} });
fake("expo-print", { printToFileAsync: async () => ({ uri: "/cache/print.pdf" }) });
const pdf = require("./healthPdf") as typeof import("./healthPdf");
const { EXPORT_FORMATS, reportPath } = require("./exportData") as typeof import("./exportData");
type HealthReport = import("./api/contract").HealthReport;
type ReportDay = import("./api/contract").ReportDay;
type PdfOptions = import("./healthPdf").PdfOptions;

// The PDF's Exercises section (SNW-120 batch 6, design 16.3).

const day = (d: string, over: Partial<ReportDay> = {}): ReportDay => ({ day: d, eatenKcal: 0, burnedKcal: null, workouts: 0, waterGlasses: null, weightG: null, nutrients: null, ...over });
const report = (): HealthReport => ({
  range: { from: "2026-12-26", to: "2026-12-29" },
  goals: { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 },
  streakDays: 6,
  days: [
    day("2026-12-26", { eatenKcal: 1690, burnedKcal: 330, workouts: 1, waterGlasses: 7, weightG: 71_900, nutrients: { n: { prot: 60_000, carb: 200_000, fat: 50_000, fib: 20_000 }, miss: {} } }),
    day("2026-12-27", { eatenKcal: 2120, waterGlasses: 5, nutrients: { n: { prot: 40_000 }, miss: { carb: 1, fat: 1 } } }),
    day("2026-12-28", { eatenKcal: 1771, burnedKcal: 165, workouts: 2, waterGlasses: 8, weightG: 71_600 }),
    day("2026-12-29", { workouts: 1 }),
  ],
  nutrientTargets: { prot: 90_000, fib: 30_000 },
  meals: [
    { day: "2026-12-28", eatenAt: "2026-12-28T15:00:00.000Z", slot: "dinner", text: null, kcal: 570, items: [{ name: "roti", qty: 2, unit: "piece", kcal: 240 }, { name: "dal makhani", qty: 1, unit: "katori", kcal: 330 }] },
    { day: "2026-12-26", eatenAt: "2026-12-26T03:00:00.000Z", slot: "breakfast", text: "chai", kcal: 120, items: [{ name: "masala chai", qty: 1, unit: "cup", kcal: 120 }] },
  ],
});
/** What GET /export/report?exercises=1 adds: most sessions first. */
const EXERCISES: NonNullable<HealthReport["exercises"]> = [
  { key: "bench_press", name: "Bench press", measure: "weight", sessions: 3, sets: 7, best: { reps: 8, weightG: 50_000 }, volume: 2_335_000 },
  { key: "push_up", name: "Push-ups", measure: "reps", sessions: 2, sets: 3, best: { reps: 25 }, volume: 45 },
  { key: "m:towelrow01", name: "Towel <rows> & \"pulls\"", measure: "reps", sessions: 1, sets: 1, best: null, volume: 0 },
  { key: "plank", name: "Plank", measure: "time", sessions: 1, sets: 2, best: { seconds: 75 }, volume: 3_725 },
];

const sha = (html: string) => createHash("sha256").update(html).digest("hex").slice(0, 16);
const COMBOS: Record<string, Omit<PdfOptions, "timeZone">> = {
  plain: { chart: false, meals: false, name: "" },
  chart: { chart: true, meals: false, name: "Sagnik" },
  everything: { chart: true, meals: true, nutrients: true, name: "Sagnik <b>Das</b>", sinceDay: "2026-12-27" },
  mealsOnly: { chart: false, meals: true, nutrients: false, name: "" },
};

test("with the switch off the HTML is byte-for-byte what it was before the section, for the same report", () => {
  // Hashes of healthPdfHtml at main e3f5045 (before batch 6), for the same report and options, as
  // SNW-113 batch 2 changed them: only the nutrient target cells ("reach 90 g") and PDF_TARGET_NOTE;
  // then a no-break space between each nutrient amount and its unit.
  const before: Record<string, string> = { plain: "446b252154219949", chart: "cdb30c8c7bc2d84c", everything: "ba039d42aaa111aa", mealsOnly: "546a3e65c3dbcf65" };
  const now = (extra: Partial<PdfOptions>, r: HealthReport = report()) =>
    Object.fromEntries(Object.entries(COMBOS).map(([k, o]) => [k, sha(pdf.healthPdfHtml(r, { ...o, timeZone: "Asia/Kolkata", ...extra } as PdfOptions))]));
  assert.deepEqual(now({}), before, "the switch left out");
  assert.deepEqual(now({ exercises: false }), before, "the switch off");
  // A reply that carries the rows anyway (exercises=1 sent, then the switch turned off) prints nothing of them.
  assert.deepEqual(now({ exercises: false }, { ...report(), exercises: EXERCISES }), before, "the switch off with rows in the reply");
  // On, every combination changes.
  const on = now({ exercises: true }, { ...report(), exercises: EXERCISES });
  for (const k of Object.keys(COMBOS)) assert.notEqual(on[k], before[k], k);
});

test("the report is read as before with the switch off, and with exercises=1 only with it on", () => {
  const r = { from: "2026-12-01", to: "2026-12-30" };
  assert.equal(reportPath(r, { meals: false }), "/export/report?from=2026-12-01&to=2026-12-30&meals=0");
  assert.equal(reportPath(r, { meals: true, exercises: false }), "/export/report?from=2026-12-01&to=2026-12-30&meals=1");
  assert.equal(reportPath(r, { meals: false, exercises: true }), "/export/report?from=2026-12-01&to=2026-12-30&meals=0&exercises=1");
});

test("the format blurbs name what the files hold now", () => {
  const blurb = Object.fromEntries(EXPORT_FORMATS.map((f) => [f.key, f.blurb]));
  assert.equal(blurb.csv, "Meals, workouts, exercise sets and weights as four tables, for a spreadsheet.");
  assert.match(blurb.json, /workouts and their exercises, your exercises, routines, weights/);
});

test("the section: one table, most sessions first, figures unmasked and names escaped, then the sources line", () => {
  assert.deepEqual(pdf.exerciseRows(EXERCISES), [
    ["Bench press", "3", "7", "50 kg × 8", "2,335 kg"],
    ["Push-ups", "2", "3", "25 reps", "45 reps"],
    ["Towel <rows> & \"pulls\"", "1", "1", "—", "0 reps"],
    ["Plank", "1", "2", "1:15", "1:02:05"],
  ]);
  const html = pdf.healthPdfHtml({ ...report(), exercises: EXERCISES }, { chart: true, meals: true, nutrients: true, exercises: true, name: "", timeZone: "Asia/Kolkata" });
  assert.match(html, /<h3>Exercises<\/h3><table><thead><tr><th>Exercise<\/th><th class="n">Sessions<\/th><th class="n">Sets<\/th><th class="n">Best set<\/th><th class="n">Volume<\/th><\/tr>/);
  assert.match(html, /Towel &lt;rows&gt; &amp; &quot;pulls&quot;/);
  assert.doesNotMatch(html, /<rows>|•/, "escaped, and never masked: the file is the user's");
  // After Nutrients and before Every meal; the summary and the day table are unchanged.
  assert.ok(html.indexOf("<h3>Nutrients</h3>") < html.indexOf("<h3>Exercises</h3>") && html.indexOf("<h3>Exercises</h3>") < html.indexOf("<h3>Every meal</h3>"));
  const off = pdf.healthPdfHtml(report(), { chart: true, meals: true, nutrients: true, name: "", timeZone: "Asia/Kolkata" });
  assert.equal(html.slice(0, html.indexOf("<h3>Exercises</h3>")), off.slice(0, off.indexOf("<h3>Every meal</h3>")));
  assert.match(html, /Calories burned: 2024 Adult Compendium of Physical Activities\. Exercise list: Snack n Sweat&#39;s own\. All figures are estimates\./);
  assert.doesNotMatch(off, /Exercise list/, "the sources line names the list only when the section is in");
  // The rows were counted but are gone by the time the report is read: a plain line, no empty table.
  const gone = pdf.healthPdfHtml({ ...report(), exercises: [] }, { chart: false, meals: false, exercises: true, name: "", timeZone: "Asia/Kolkata" });
  assert.match(gone, /<h3>Exercises<\/h3><div class="note">No exercises in this period\.<\/div>/);
  assert.doesNotMatch(gone, /NaN|undefined|Infinity/);
});

test("the switch shows only when the period has an exercise, and the reply's count is what it adds", () => {
  assert.equal(pdf.exercisesShown(null), false, "still counting");
  assert.equal(pdf.exercisesShown({ days: [] }), false, "a server before batch 6 sends no count");
  assert.equal(pdf.exercisesShown({ days: [], exercises: 0 }), false);
  assert.equal(pdf.exercisesShown({ days: [], exercises: 1 }), true);
});

test("the page estimate counts the section, and its line says what it adds", () => {
  // Under a week's table (14 rows fit under three card rows and the chart) the heading and one
  // row still fit above the footer; four rows don't.
  assert.equal(pdf.pageEstimate(7, true, null, { cards: 3, nutrients: 0 }), 1);
  assert.equal(pdf.pageEstimate(7, true, null, { cards: 3, nutrients: 0, exercises: 1 }), 1);
  assert.equal(pdf.exercisePagesLine(7, true, 1, { cards: 3, nutrients: 0 }), "Fits on the pages above");
  assert.equal(pdf.pageEstimate(7, true, null, { cards: 3, nutrients: 0, exercises: 4 }), 2);
  assert.equal(pdf.exercisePagesLine(7, true, 4, { cards: 3, nutrients: 0 }), "Adds about 1 page");
  // After the Nutrients section's 33 rows it is a page further on.
  assert.equal(pdf.pageEstimate(7, true, null, { cards: 3, nutrients: 33, exercises: 4 }), 3);
  // A month's table ends part way down page two: 12 rows fit under it, 20 run onto a third.
  assert.equal(pdf.pageEstimate(30, true, null, { cards: 3, nutrients: 0 }), 2);
  assert.equal(pdf.exercisePagesLine(30, true, 12, { cards: 3, nutrients: 0 }), "Fits on the pages above");
  assert.equal(pdf.pageEstimate(30, true, null, { cards: 3, nutrients: 0, exercises: 20 }), 3);
  // A long list runs on: 60 rows take more than a page.
  assert.equal(pdf.exercisePagesLine(30, true, 60, { cards: 3, nutrients: 0 }), "Adds about 2 pages");
  // The meals come after the section, so the meal line counts it too.
  const size = { days: [{ day: "a", itemChars: [30, 60, 90] }] };
  assert.ok(pdf.pageEstimate(30, true, size, { cards: 3, nutrients: 0, exercises: 30 }) > pdf.pageEstimate(30, true, size, { cards: 3, nutrients: 0 }));
  // Off (0 rows) is the estimate it was.
  assert.equal(pdf.pageEstimate(30, true, size, { cards: 3, nutrients: 33, exercises: 0 }), pdf.pageEstimate(30, true, size, { cards: 3, nutrients: 33 }));
});
