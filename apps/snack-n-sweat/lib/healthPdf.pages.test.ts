import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const pdf = require("./healthPdf") as typeof import("./healthPdf");
type ReportSize = import("./api/contract").ReportSize;

// Item-line characters as GET /export/report/size counts them: masala chai alone (30), roti and
// dal (60), all three (90); and a made-up meal of 20 long item names (1,530).
const light = (n: number): ReportSize["days"] => Array.from({ length: n }, (_, i) => ({ day: `d${i}`, itemChars: [30, 60, 90] }));
const heavy = (n: number): ReportSize["days"] => Array.from({ length: n }, (_, i) => ({ day: `h${i}`, itemChars: [1530, 1530, 1530, 1530] }));

// Each case is a PDF the phone made (simulator, expo-print, 30 Dec 2026), and the pages it has.
test("the page estimate counts what prints, as the phone's PDFs came out", () => {
  // The table alone: 17 rows under the summary and chart, then 36 a page.
  assert.equal(pdf.pageEstimate(7, true), 1);
  assert.equal(pdf.pageEstimate(30, true), 2);
  assert.equal(pdf.pageEstimate(364, true), 11);
  // Last 30 days, 87 short meals over 29 days: 7 pages.
  assert.equal(pdf.pageEstimate(30, true, { days: light(29) }), 7);
  // This year, 1,362 meals: 90 days of short ones, then 273 days of four 20-item meals: 389 pages.
  // Counting days (the old estimate) said 53 for a year, whatever the meals.
  assert.equal(pdf.pageEstimate(364, true, { days: [...light(90), ...heavy(273)] }), 389);
});

test("a long meal takes its own room; no meals add nothing", () => {
  assert.equal(pdf.pageEstimate(7, true, { days: [] }), 1);
  // With the nutrient cards (SNW-67) the summary is a card row taller, so two short meals no
  // longer fit under a week's table; a 20-item one never did.
  assert.equal(pdf.pageEstimate(7, true, { days: [{ day: "a", itemChars: [30, 60] }] }), 2);
  assert.equal(pdf.pageEstimate(7, true, { days: [{ day: "a", itemChars: [1530, 1530] }] }), 2);
  // Without the chart the table starts higher up, so more of it fits on page one.
  assert.equal(pdf.pageEstimate(19, false), 1);
  assert.equal(pdf.pageEstimate(19, true), 2);
});

test("the sheet's lines", () => {
  assert.equal(pdf.mealPagesLine(30, true, null), "Counting the meals…");
  assert.equal(pdf.mealPagesLine(30, true, { days: light(29) }), "Adds about 5 pages");
  assert.equal(pdf.mealPagesLine(7, true, { days: [{ day: "a", itemChars: [30] }] }), "Fits on the pages above");
  assert.equal(pdf.mealPagesLine(7, true, { days: [{ day: "a", itemChars: [1530, 1530] }] }), "Adds about 1 page");
  assert.equal(pdf.pagesLine(2, false), "About 2 pages");
  assert.equal(pdf.pagesLine(1, true), "About 1 page · the PDF shows every figure, even with privacy mode on.");
  assert.equal(pdf.pagesLine(null, false), "Counting pages…");
});

test("the nutrient cards and the Nutrients section take their room (SNW-67)", () => {
  // Three nutrient cards make the summary three card rows; a fourth (one target) a fourth row.
  assert.equal(pdf.pageEstimate(11, true), 1);
  assert.equal(pdf.pageEstimate(11, true, null, { cards: 4, nutrients: 0 }), 2);
  assert.equal(pdf.pageEstimate(7, true, null, { cards: 3, nutrients: 33 }), 2);
  assert.equal(pdf.nutrientPagesLine(7, true, 3), "Adds about 1 page");
  assert.equal(pdf.nutrientPagesLine(30, true, 3), "Adds about 1 page");
  assert.equal(pdf.NUTRIENT_ROWS, 33);
});
