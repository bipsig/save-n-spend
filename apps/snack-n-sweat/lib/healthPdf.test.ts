import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const pdf = require("./healthPdf") as typeof import("./healthPdf");
const { htmlEscape } = require("./pdfShell") as typeof import("./pdfShell");
type HealthReport = import("./api/contract").HealthReport;
type ReportDay = import("./api/contract").ReportDay;

const day = (d: string, over: Partial<ReportDay> = {}): ReportDay => ({ day: d, eatenKcal: 0, burnedKcal: null, workouts: 0, waterGlasses: null, weightG: null, ...over });
const report = (over: Partial<HealthReport> = {}): HealthReport => ({
  range: { from: "2026-12-26", to: "2026-12-29" },
  goals: { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 },
  streakDays: 6,
  days: [
    day("2026-12-26", { eatenKcal: 1690, burnedKcal: 330, workouts: 1, waterGlasses: 7, weightG: 71_900 }),
    day("2026-12-27", { eatenKcal: 2120, workouts: 0, waterGlasses: 5 }),
    day("2026-12-28", { eatenKcal: 1771, burnedKcal: 165, workouts: 1, waterGlasses: 8, weightG: 71_600 }),
    day("2026-12-29", { workouts: 1 }),
  ],
  ...over,
});

test("periods are whole days in the account's calendar, both ends in", () => {
  assert.deepEqual(pdf.periodRange("7d", "2026-12-29"), { from: "2026-12-23", to: "2026-12-29" });
  assert.deepEqual(pdf.periodRange("30d", "2026-12-29"), { from: "2026-11-30", to: "2026-12-29" });
  assert.deepEqual(pdf.periodRange("3m", "2026-12-29"), { from: "2026-09-30", to: "2026-12-29" });
  assert.deepEqual(pdf.periodRange("year", "2026-12-29"), { from: "2026-01-01", to: "2026-12-29" });
  for (const p of pdf.PDF_PERIODS) assert.ok(pdf.daysIn(pdf.periodRange(p.key, "2028-12-31")) <= 366, p.key);
  assert.equal(pdf.daysIn({ from: "2026-11-30", to: "2026-12-29" }), 30);
  assert.equal(pdf.rangeLabel({ from: "2026-11-30", to: "2026-12-29" }), "30 Nov – 29 Dec 2026");
  assert.equal(pdf.rangeLabel({ from: "2025-12-30", to: "2026-01-05" }), "30 Dec 2025 – 5 Jan 2026");
});

test("the summary cards, from the days; days without meals don't drag the average down", () => {
  const f = pdf.summaryFigures(report());
  assert.deepEqual(f.map((x) => [x.label, x.value, x.sub]), [
    ["Eaten a day", "1,860 kcal", "estimate · target 2,000"],
    ["Days logged", "3 of 4", "streak 6"],
    ["Workouts", "3", "5.3 a week"],
    ["Burned in workouts", "495 kcal", "estimate"],
    ["Weight change", "−0.3 kg", "71.9 → 71.6"],
    ["Water a day", "6.7 glasses", "goal 8"],
  ]);
});

test("Days logged counts from the first day with history when it is inside the period (SNW-102)", () => {
  const r = report({ days: [day("2026-12-26"), day("2026-12-27"), day("2026-12-28", { eatenKcal: 1771 }), day("2026-12-29", { eatenKcal: 1500 })] });
  const logged = (since: string | null) => pdf.summaryFigures(r, since)[1].value;
  assert.equal(logged(null), "2 of 4", "no first day: the whole period");
  assert.equal(logged("2026-12-28"), "2 of 2", "an account made on 28 Dec");
  assert.equal(logged("2026-12-29"), "2 of 2", "a meal backdated before the account's first day starts the count");
  assert.equal(logged("2026-11-01"), "2 of 4", "history older than the period");
  assert.match(pdf.healthPdfHtml(r, { chart: false, meals: false, name: "", timeZone: "Asia/Kolkata", sinceDay: "2026-12-28" }), /2 of 2/);
});

test("over the target reads in words, never as a negative", () => {
  assert.equal(pdf.targetLine(2120, 2000), "estimate · 120 over the 2,000 target");
  assert.equal(pdf.targetLine(1880, 2000), "estimate · target 2,000");
  assert.equal(pdf.targetLine(1880, null), "estimate · no daily target");
  const over = pdf.summaryFigures(report({ days: [day("2026-12-27", { eatenKcal: 2120 })] }))[0];
  assert.equal(over.sub, "estimate · 120 over the 2,000 target");
  for (const f of pdf.summaryFigures(report())) assert.doesNotMatch(`${f.value} ${f.sub}`, /-\d/);
});

test("an empty period has dashes and plain words, no NaN", () => {
  const f = pdf.summaryFigures(report({ range: { from: "2026-12-29", to: "2026-12-29" }, days: [day("2026-12-29")], streakDays: 0, goals: { kcalTarget: null, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null } }));
  assert.deepEqual(f.map((x) => `${x.value} | ${x.sub}`), ["— | no meals logged", "0 of 1 | streak 0", "0 | 0 a week", "— | no estimate", "— | no weigh-ins", "— | no goal"]);
  const html = pdf.healthPdfHtml(report({ days: [day("2026-12-29")] }), { chart: true, meals: true, name: "", timeZone: "Asia/Kolkata" });
  assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  assert.match(html, /No weigh-ins in this period/);
});

test("the day table goes newest first, with dashes where a day has nothing", () => {
  assert.deepEqual(pdf.dayRows(report().days), [
    ["29 Dec", "—", "—", "1", "—", "—", "—", "—", "—"],
    ["28 Dec", "1,771", "165", "1", "8", "71.6", "—", "—", "—"],
    ["27 Dec", "2,120", "—", "0", "5", "—", "—", "—", "—"],
    ["26 Dec", "1,690", "330", "1", "7", "71.9", "—", "—", "—"],
  ]);
});

test("every string from the account is escaped, and the estimate labels and sources are there", () => {
  const html = pdf.healthPdfHtml(report({
    meals: [{ day: "2026-12-28", eatenAt: "2026-12-28T15:00:00.000Z", slot: "dinner", text: "<script>x</script>", kcal: 570, items: [{ name: "<img src=x onerror=alert(1)>", qty: 1, unit: "katori & a \"bit\"", kcal: 330 }] }],
  }), { chart: true, meals: true, name: "Sagnik <b>Das</b>", timeZone: "Asia/Kolkata" });
  assert.doesNotMatch(html, /<img src=x|<b>Das|<script>x/);
  assert.match(html, /Sagnik &lt;b&gt;Das&lt;\/b&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /katori &amp; a &quot;bit&quot;/);
  assert.match(html, /Dinner · 8:30 pm/);
  assert.match(html, /All figures are estimates\./);
  assert.match(html, /Target: your current daily goal\./);
  assert.match(html, /USDA FoodData Central/);
  assert.match(html, /<svg class="chart"/);
  assert.match(html, /target 68\.0 kg/);
  assert.equal(htmlEscape(`'"<>&`), "&#39;&quot;&lt;&gt;&amp;");
  // Switches off: no chart and no meal list.
  const plain = pdf.healthPdfHtml(report(), { chart: false, meals: false, name: "", timeZone: "Asia/Kolkata" });
  assert.doesNotMatch(plain, /<svg|Every meal/);
});

test("the file name", () => {
  // The page estimate is in healthPdf.pages.test.ts.
  assert.equal(pdf.pdfFileName({ from: "2026-11-30", to: "2026-12-29" }), "snack-n-sweat-report-2026-11-30-to-2026-12-29.pdf");
});
