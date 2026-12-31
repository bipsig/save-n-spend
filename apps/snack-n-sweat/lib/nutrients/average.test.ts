import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fake, ROOT_DIR } from "../../test/node";
import type { NutrientDaysReply, WeekReview } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const a = require("./average") as typeof import("./average");
const h = require("../format/health") as typeof import("../format/health");
const pdf = require("../healthPdf") as typeof import("../healthPdf");
const { NUTRIENT } = require("./list") as typeof import("./list");
const { accountToday, isReread, replyOfToday } = require("../today") as typeof import("../today");
type HealthReport = import("../api/contract").HealthReport;

const NB = "\u00a0";
// A week of made-up days as GET /nutrients/days gives them: 21 Dec fully tracked, 22 Dec partly
// (a rough guess at lunch), 23 Dec a meal from before nutrients only, 24 and 26 Dec tracked, no
// meal on 25 or 27 Dec.
const reply: NutrientDaysReply = {
  days: [
    { day: "2026-12-21", n: { prot: 60_000, carb: 200_000, fat: 50_000, fib: 20_000 }, miss: {}, meals: 3, untrackedMeals: 0 },
    { day: "2026-12-22", n: { prot: 40_000, carb: 150_000, fat: 30_000 }, miss: { prot: 1, carb: 1, fat: 1, fib: 3 }, meals: 3, untrackedMeals: 0 },
    { day: "2026-12-23", n: {}, miss: { prot: 1, carb: 1, fat: 1, fib: 1 }, meals: 1, untrackedMeals: 1 },
    { day: "2026-12-24", n: { prot: 80_000, carb: 210_000, fat: 62_300, fib: 25_000 }, miss: {}, meals: 2, untrackedMeals: 0 },
    { day: "2026-12-26", n: { prot: 70_000, carb: 190_000, fat: 47_000, fib: 0 }, miss: {}, meals: 2, untrackedMeals: 0 },
  ],
  targets: { prot: 120_000, fib: 30_000 },
};
const week = { from: "2026-12-21", to: "2026-12-27" };

test("an average counts only the days every meal has the nutrient, and says how many", () => {
  const p = a.nutrientAverage(reply.days, "prot", 7);
  assert.deepEqual(p, { value: 70_000, tracked: 3, of: 7 }, "(60 + 80 + 70) / 3; the partly tracked 40 and the untracked day stay out");
  assert.equal(a.averageText(p, "prot", false), `70${NB}g a day`);
  assert.equal(a.trackedLine(p), "3 of 7 days tracked");
  // A known 0 is a real figure and counts; an unknown one is never 0.
  assert.deepEqual(a.nutrientAverage(reply.days, "fib", 7), { value: Math.round(45_000 / 3), tracked: 3, of: 7 });
  const none = a.nutrientAverage(reply.days, "vc", 7);
  assert.deepEqual(none, { value: null, tracked: 0, of: 7 });
  assert.equal(a.averageText(none, "vc", false), "No tracked days");
  assert.equal(a.trackedLine({ tracked: 1, of: 1 }), "1 of 1 day tracked");
  assert.equal(a.fullyTracked(reply.days[1], "prot"), false);
  assert.equal(a.fullyTracked(reply.days[2], "prot"), false);
});

test("the days an average is of start at the join day, unless older days were restored", () => {
  const r = { from: "2026-12-01", to: "2026-12-30" };
  assert.equal(a.countedDays(r, null, []), 30);
  assert.equal(a.countedDays(r, "2026-11-01", []), 30);
  assert.equal(a.countedDays(r, "2026-12-21", reply.days), 10);
  assert.equal(a.countedDays(r, "2026-12-24", reply.days), 10, "a restore brought 21 Dec");
  assert.equal(a.countedDays(r, "2026-12-30", []), 1);
  assert.deepEqual(a.rangeOf("1w", "2026-12-30"), { from: "2026-12-24", to: "2026-12-30" });
  assert.deepEqual(a.rangeOf("1y", "2026-12-30"), { from: "2025-12-31", to: "2026-12-30" }, "365 days, both ends in");
  // A year's range names its years; it read "31 Dec to 30 Dec" on the simulator.
  assert.equal(a.rangeWords("2025-12-31", "2026-12-30"), "31 Dec 2025 to 30 Dec 2026");
  assert.equal(a.rangeWords("2026-12-01", "2026-12-30"), "1 to 30 Dec");
  assert.equal(a.axisStart("2025-12-31", "2026-12-30"), "31 Dec 2025");
  assert.equal(a.axisStart("2026-12-24", "2026-12-30"), "24 Dec");
});

test("the chart has a slot a day: tracked, partly tracked, not tracked or nothing logged, never a 0 for unknown", () => {
  const days = a.chartDays(reply.days, "prot", week);
  assert.deepEqual(days.map((d) => [d.day.slice(8), d.kind, d.value]), [
    ["21", "tracked", 60_000], ["22", "partly", 40_000], ["23", "untracked", 0], ["24", "tracked", 80_000],
    ["25", "none", 0], ["26", "tracked", 70_000], ["27", "none", 0],
  ]);
  assert.deepEqual(days.map((d) => a.chartDayText(d, "prot", false)), [`60${NB}g`, `at least 40${NB}g`, "Not tracked", `80${NB}g`, "Nothing logged", `70${NB}g`, "Nothing logged"]);
  const avg = a.nutrientAverage(reply.days, "prot", 7);
  assert.equal(a.chartSummary("prot", week, avg, 120_000, false), "Protein, 21 to 27 Dec, average 70 grams a day over 3 of 7 days tracked, target to reach 120 grams");
});

test("privacy mode masks every nutrient figure; names and day counts stay", () => {
  const avg = a.nutrientAverage(reply.days, "prot", 7);
  const masked = [
    a.averageText(avg, "prot", true),
    a.ruleLabel("Target", 120_000, "prot", true),
    a.ruleLabel("Average", 70_000, "prot", true),
    a.topAmount({ name: "dal makhani", amount: 204_000, times: 14 }, "prot", true),
    a.chartDayText(a.chartDays(reply.days, "prot", week)[1], "prot", true),
    a.chartSummary("prot", week, avg, 120_000, true),
  ];
  for (const s of masked) assert.doesNotMatch(s.replace(/\d+ of \d+ days|21 to 27/g, ""), /\d/, s);
  assert.equal(masked[0], `••${NB}g a day`);
  assert.match(masked[5], /^Protein, 21 to 27 Dec, Hidden, 3 of 7 days tracked$/);
  const rows = a.weekNutrients({ nutrients: reply, from: week.from, week: { start: week.from, end: week.to } }, true, null)!.rows;
  for (const row of rows) {
    assert.doesNotMatch(`${row.value} ${row.target ?? ""}`, /\d/, row.value);
    assert.match(row.label, /Hidden/);
  }
});

test("the weekly review's block: the nutrients with targets, or protein, carbs and fat, and nothing under 3 tracked days", () => {
  const r = (n: NutrientDaysReply | undefined): Pick<WeekReview, "nutrients" | "from" | "week"> => ({ nutrients: n, from: week.from, week: { start: week.from, end: week.to } });
  const set = a.weekNutrients(r(reply), false, null)!;
  assert.deepEqual(set.rows.map((x) => [x.name, x.value, x.line, x.target]), [
    ["Protein", `Average 70${NB}g a day`, "3 of 7 days tracked", `reach 120${NB}g`],
    ["Fibre", `Average 15${NB}g a day`, "3 of 7 days tracked", `reach 30${NB}g`],
  ]);
  assert.equal(set.enough, true);
  assert.doesNotMatch(JSON.stringify(set), /better|worse|more than|less than|↑|↓|▲|▼/);
  const plain = a.weekNutrients(r({ ...reply, targets: {} }), false, null)!;
  assert.deepEqual(plain.rows.map((x) => x.key), ["prot", "carb", "fat"]);
  const thin = a.weekNutrients(r({ days: reply.days.slice(0, 3), targets: {} }), false, null)!;
  assert.equal(thin.enough, false, "one tracked day");
  assert.equal(thin.rows[0].value, "Not enough tracked days");
  assert.equal(a.NOT_ENOUGH_WEEK, "Not enough tracked days this week");
  assert.equal(a.weekNutrients(r(undefined), false, null), null, "a server before the block");
});

test("SNW-105: the weekly review's days tracked count from the first day with history, as the page", () => {
  // A full week (state `full`, from Monday 14 Dec) whose history starts on Friday 18 Dec through a
  // restore: the server's food.countedDays is 7, the page rule gives 3.
  const days = ["2026-12-18", "2026-12-19"].map((day) => ({ day, n: { prot: 50_000 }, miss: {}, meals: 2, untrackedMeals: 0 }));
  const review = { from: "2026-12-14", week: { start: "2026-12-14", end: "2026-12-20" }, food: { countedDays: 7 }, nutrients: { days, targets: { prot: 90_000 } } } as unknown as WeekReview;
  assert.equal(a.weekNutrients(review, false, "2026-12-18")!.rows[0].line, "2 of 3 days tracked");
  assert.equal(a.countedDays({ from: "2026-12-14", to: "2026-12-20" }, "2026-12-18", days), 3, "the page's own count");
  assert.equal(a.weekNutrients(review, false, "2026-11-02")!.rows[0].line, "2 of 7 days tracked", "older history: the whole week");
  assert.equal(a.weekNutrients(review, false, null)!.rows[0].line, "2 of 7 days tracked", "no session: the week as the server counts it");
});

test("the PDF's nutrient figures are the nutrient page's for the same days", () => {
  // The report as GET /export/report gives it: every day of the range, its nutrients from the
  // same aggregation as GET /nutrients/days (snw-api's test checks that half).
  const byDay = new Map(reply.days.map((d) => [d.day, { n: d.n, miss: d.miss }]));
  const days = ["21", "22", "23", "24", "25", "26", "27"].map((d) => `2026-12-${d}`);
  const report: HealthReport = {
    range: week,
    goals: { kcalTarget: null, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null },
    streakDays: 0,
    days: days.map((day) => ({ day, eatenKcal: byDay.has(day) ? 1500 : 0, burnedKcal: null, workouts: 0, waterGlasses: null, weightG: null, nutrients: byDay.get(day) ?? null })),
    nutrientTargets: reply.targets,
  };
  assert.deepEqual(pdf.nutrientDaysOf(report.days), reply.days.map(({ day, n, miss }) => ({ day, n, miss })));
  const cards = pdf.nutrientFigures(report);
  assert.deepEqual(cards.map((c) => c.label), ["Protein a day", "Carbs a day", "Fat a day", "Fibre a day"]);
  for (const [i, key] of (["prot", "carb", "fat", "fib"] as const).entries()) {
    const screen = a.nutrientAverage(reply.days, key, a.countedDays(week, null, reply.days))
    assert.equal(cards[i].value, h.nutrientText(screen.value as number, NUTRIENT[key], false), key);
    assert.match(cards[i].sub, new RegExp(a.trackedLine(screen)), key);
  }
  assert.equal(cards[0].sub, `estimate · 3 of 7 days tracked · reach 120${NB}g`);
  assert.equal(cards[1].value, `${Math.round((200 + 210 + 190) / 3 * 10) / 10}${NB}g`);
  // Protein, carbs and fat by day, newest first: "≥" for partly tracked, "—" for not tracked or no meal.
  assert.deepEqual(pdf.dayRows(report.days).map((r) => r.slice(6)), [
    ["—", "—", "—"], ["70", "190", "47"], ["—", "—", "—"], ["80", "210", "62.3"], ["—", "—", "—"], ["≥ 40", "≥ 150", "≥ 30"], ["60", "200", "50"],
  ]);
  // The Nutrients section lists every nutrient with a tracked day.
  assert.deepEqual(pdf.nutrientTableRows(report).map((r) => r[0]), ["Protein", "Carbs", "Fat", "Fibre"]);
  assert.deepEqual(pdf.nutrientTableRows(report)[0], ["Protein", `70${NB}g`, "3 of 7", `reach 120${NB}g`]);
  const html = pdf.healthPdfHtml(report, { chart: false, meals: false, nutrients: true, name: "", timeZone: "Asia/Kolkata" });
  assert.match(html, /<h3>Nutrients<\/h3>/);
  assert.match(html, /Protein a day/);
  assert.match(html, /every meal that day has that nutrient/);
  assert.doesNotMatch(pdf.healthPdfHtml(report, { chart: false, meals: false, name: "", timeZone: "Asia/Kolkata" }), /<h3>Nutrients<\/h3>/, "off by default");
  // A server before nutrients: dashes, no NaN.
  const old = pdf.healthPdfHtml({ ...report, nutrientTargets: undefined, days: report.days.map(({ nutrients: _n, ...d }) => d) }, { chart: true, meals: false, nutrients: true, name: "", timeZone: "Asia/Kolkata" });
  assert.doesNotMatch(old, /NaN|undefined|Infinity/);
  assert.match(old, /No tracked days in this period/);
});

test("the PDF counts its N of M days from the first day with history, as the page and Progress do (SNW-99, SNW-102)", () => {
  // Accounts from the batch 4 check, each as the page sees it (GET /nutrients/days: days with a
  // meal) and as the PDF sees it (GET /export/report: every day of the period).
  const tracked = { n: { prot: 15_000 }, miss: {} };
  const reportOver = (range: { from: string; to: string }, mealDays: string[]): HealthReport => {
    const out: HealthReport["days"] = [];
    for (let d = range.from; d <= range.to; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
      const meal = mealDays.includes(d);
      out.push({ day: d, eatenKcal: meal ? 1500 : 0, burnedKcal: null, workouts: 0, waterGlasses: null, weightG: null, nutrients: meal ? tracked : null });
    }
    return { range, goals: { kcalTarget: null, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null }, streakDays: 0, days: out, nutrientTargets: {} };
  };
  const dec = { from: "2026-12-01", to: "2026-12-30" };
  const cases: { name: string; range: { from: string; to: string }; since: string | null; meals: string[]; of: number }[] = [
    { name: "B, made today, meals backdated from 21 Dec", range: dec, since: "2026-12-30", meals: ["2026-12-21", "2026-12-22", "2026-12-24", "2026-12-29", "2026-12-30"], of: 10 },
    { name: "D, an export restored into an empty account", range: dec, since: "2026-12-21", meals: ["2026-12-21", "2026-12-22", "2026-12-24", "2026-12-29", "2026-12-30"], of: 10 },
    { name: "E, one meal on 29 Dec", range: dec, since: "2026-12-29", meals: ["2026-12-29"], of: 2 },
    { name: "E over the last 7 days", range: { from: "2026-12-24", to: "2026-12-30" }, since: "2026-12-29", meals: ["2026-12-29"], of: 2 },
    { name: "C, Los Angeles, over the year end", range: { from: "2025-12-28", to: "2026-01-03" }, since: "2025-12-30", meals: ["2025-12-31", "2026-01-01", "2026-01-02"], of: 5 },
    { name: "A, history older than the period", range: dec, since: "2026-11-20", meals: ["2026-12-01", "2026-12-04", "2026-12-08"], of: 30 },
    { name: "no first day known", range: dec, since: null, meals: ["2026-12-29"], of: 30 },
  ];
  for (const c of cases) {
    const report = reportOver(c.range, c.meals);
    const pageDays = pdf.nutrientDaysOf(report.days);
    const page = a.nutrientAverage(pageDays, "prot", a.countedDays(c.range, c.since, pageDays));
    assert.equal(page.of, c.of, c.name);
    assert.equal(pdf.reportOf(report, c.since), c.of, c.name);
    assert.match(pdf.nutrientFigures(report, c.since)[0].sub, new RegExp(` ${a.trackedLine(page)}`), c.name);
    assert.equal(pdf.nutrientTableRows(report, c.since)[0][2], `${page.tracked} of ${page.of}`, c.name);
    const logged = pdf.summaryFigures(report, c.since).find((f) => f.label === "Days logged")!;
    assert.equal(logged.value, `${c.meals.length} of ${c.of}`, c.name);
    const html = pdf.healthPdfHtml(report, { chart: false, meals: false, nutrients: true, name: "", timeZone: "Asia/Kolkata", sinceDay: c.since });
    assert.match(html, new RegExp(`${c.meals.length} of ${c.of} day`), c.name);
  }
});

test("a nutrient's page and Progress end their range on the day Today shows, the server's when the phone's date differs (SNW-101)", () => {
  // The phone says 31 Dec; the account's zone (changed on another phone) is still on 30 Dec.
  const theirs = { date: "2026-12-30" };
  const shown = (fromCache: boolean, readAgain: boolean) => accountToday(replyOfToday(theirs, "2026-12-31", { fromCache, readAgain }), "2026-12-31");
  assert.equal(shown(false, false), "2026-12-31", "before Today's reread, the phone's day");
  assert.equal(shown(false, true), "2026-12-30", "the server answered 30 Dec again");
  assert.equal(shown(true, true), "2026-12-31", "a saved copy of another day never moves it");
  assert.deepEqual(a.rangeOf("1m", shown(false, true)), { from: "2026-12-01", to: "2026-12-30" });
  assert.deepEqual(a.rangeOf("1w", shown(false, true)), { from: "2026-12-24", to: "2026-12-30" });
  // A phone a day behind the account (Los Angeles phone, Kolkata account, at the year end).
  const ahead = { date: "2027-01-01" };
  const r = a.rangeOf("1y", accountToday(replyOfToday(ahead, "2026-12-31", { fromCache: false, readAgain: isReread({ today: "2026-12-31", after: 1 }, "2026-12-31", 2) }), "2026-12-31"));
  assert.deepEqual(r, { from: "2026-01-02", to: "2027-01-01" });
  assert.equal(a.rangeWords(r.from, r.to), "2 Jan 2026 to 1 Jan 2027");
  assert.equal(accountToday(undefined, "2026-12-31"), "2026-12-31", "no reply yet, or offline with none saved");
});

test("the export sheet ends a PDF's period on the day Today shows, the server's when the phone's date differs (SNW-108)", () => {
  // The phone says 31 Dec; the account's zone (changed on another phone) is still on 30 Dec.
  const today = accountToday(replyOfToday({ date: "2026-12-30" }, "2026-12-31", { fromCache: false, readAgain: true }), "2026-12-31");
  const range = pdf.periodRange("30d", today);
  assert.deepEqual(range, { from: "2026-12-01", to: "2026-12-30" });
  assert.equal(pdf.pdfFileName(range), "snack-n-sweat-report-2026-12-01-to-2026-12-30.pdf");
  assert.deepEqual(pdf.periodRange("year", accountToday(replyOfToday({ date: "2027-01-01" }, "2026-12-31", { fromCache: false, readAgain: true }), "2026-12-31")), { from: "2027-01-01", to: "2027-01-01" });
  // The sheet takes that day from useTodayReply, as Progress and the nutrient page do, never the phone's own.
  const sheet = readFileSync(join(ROOT_DIR, "components/sheets/ExportSheet.tsx"), "utf8");
  assert.match(sheet, /const \{ today \} = useTodayReply\(timeZone\)/);
  assert.doesNotMatch(sheet, /todayIn\(/);
  assert.match(sheet, /periodRange\(period, today\)/);
  assert.match(sheet, /exportPdf\([^\n]*\}, today, timeZone\)/);
});

test("Progress's chips: protein first, then the nutrients with a target, then the rest of Main", () => {
  assert.deepEqual(a.progressKeys({}), ["prot", "carb", "fat", "fib", "sug", "sat", "na", "chol"]);
  assert.deepEqual(a.progressKeys({ fib: 30_000, na: 2_000_000, vc: 90_000 }).slice(0, 5), ["prot", "fib", "na", "vc", "carb"]);
  assert.equal(a.seeLine("prot"), "See protein");
  assert.equal(a.seeLine("b12"), "See Vitamin B12", "midName, as batch 3 writes names in a sentence");
  assert.equal(a.seeLine("b1"), "See thiamin (B1)");
  assert.equal(a.timesText(1), "once");
  assert.equal(a.timesText(14), "14 times");
  assert.equal(a.nutrientTopPath("prot", week), "/nutrients/top?key=prot&from=2026-12-21&to=2026-12-27");
});

test("a PDF amount keeps its number and unit together, so a card line never ends on 'reach 60' with 'g' below", () => {
  assert.equal(a.pdfAmount(60_000, "prot"), `60${NB}g`);
  assert.equal(a.pdfAmount(2_000_000, "na"), `2,000${NB}mg`);
  assert.doesNotMatch(a.pdfAmount(62_400, "prot"), / /);
});
