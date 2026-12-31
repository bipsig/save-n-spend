import { test } from "node:test";
import assert from "node:assert/strict";
import { RESTORE_REFUSALS, checkRestoreText, clashLine, exportedLine, fileSummary, resultRows } from "./restoreFile";

const file = (over: Record<string, unknown> = {}) => JSON.stringify({
  app: "snack-n-sweat", version: 1, exportedAt: "2026-12-28T18:40:00.000Z", user: {},
  meals: [{}, {}, {}], usualMeals: [{}], myFoods: [], workouts: [{}], weights: [{}, {}], water: [{}], reports: [{}], consentLog: [{}],
  ...over,
});

test("a Snack n Sweat export is read with what it holds", () => {
  const r = checkRestoreText(file());
  assert.ok(r.ok);
  assert.deepEqual(r.counts, { meals: 3, workouts: 1, weights: 2, water: 1, usualMeals: 1, myFoods: 0 });
  assert.equal(r.exportedAt, "2026-12-28T18:40:00.000Z");
});

test("a 0.1.x export, with no app or version, is still ours", () => {
  const r = checkRestoreText(JSON.stringify({ exportedAt: "2026-12-20T10:00:00.000Z", user: {}, meals: [] }));
  assert.equal(r.ok, true);
});

test("a Save n Spend backup, another file, bad JSON, a newer export and a big file are refused here", () => {
  const sns = JSON.stringify({ version: 1, exportedAt: "2026-12-28T10:00:00.000Z", accounts: [], transactions: [] });
  const cases: [string, string, number?][] = [
    [sns, RESTORE_REFUSALS.saveNSpend],
    [JSON.stringify({ hello: "world" }), RESTORE_REFUSALS.notOurs],
    [JSON.stringify([1, 2]), RESTORE_REFUSALS.notOurs],
    [JSON.stringify({ app: "save-n-spend", exportedAt: "x", meals: [] }), RESTORE_REFUSALS.notOurs],
    ["{ not json", RESTORE_REFUSALS.notJson],
    [file({ version: 2 }), RESTORE_REFUSALS.newer],
    [file(), RESTORE_REFUSALS.tooBig, 11 * 1024 * 1024],
  ];
  for (const [text, message, bytes] of cases) assert.deepEqual(checkRestoreText(text, bytes), { ok: false, message });
});

test("the confirm sheet's lines", () => {
  assert.equal(fileSummary({ meals: 214, workouts: 38, weights: 61, water: 120, usualMeals: 6, myFoods: 14 }), "214 meals, 38 workouts, 61 weights, 120 days of water, 6 usual meals, 14 of your figures");
  assert.equal(fileSummary({ meals: 1, workouts: 0, weights: 1, water: 1, usualMeals: 1, myFoods: 1 }), "1 meal, 1 weight, 1 day of water, 1 usual meal, 1 of your figures");
  assert.equal(fileSummary({ meals: 0, workouts: 0, weights: 0, water: 0, usualMeals: 0, myFoods: 0 }), "No entries");
  // 18:40 UTC on 28 Dec is past midnight in Kolkata.
  assert.equal(exportedLine("2026-12-28T18:40:00.000Z", "Asia/Kolkata"), "Export from 29 Dec 2026");
  assert.equal(exportedLine("2026-12-28T18:40:00.000Z", "UTC"), "Export from 28 Dec 2026");
});

test("the result sheet shows each kind the file held, and the goals when they were set", () => {
  const rows = resultRows({
    added: { meals: 12, workouts: 3, weights: 5, water: 0, usualMeals: 0, myFoods: 0, goals: true },
    skipped: { meals: 202, workouts: 35, weights: 56, water: 120, usualMeals: 0, myFoods: 0 },
  });
  assert.deepEqual(rows, [
    { label: "Meals", added: "12 added", here: "202 already here" },
    { label: "Workouts", added: "3 added", here: "35 already here" },
    { label: "Weights", added: "5 added", here: "56 already here" },
    { label: "Water", added: "0 added", here: "120 days already here" },
    { label: "Goals", added: "Added", here: null },
  ]);
});

test("SNW-127: the result sheet says how many own exercises were skipped over a name already in use", () => {
  const reply = (nameClashes?: number) => ({
    added: { meals: 0, workouts: 3, weights: 0, water: 0, usualMeals: 0, myFoods: 0, goals: false },
    skipped: { meals: 0, workouts: 0, weights: 0, water: 0, usualMeals: 0, myFoods: 0 },
    ...(nameClashes === undefined ? {} : { nameClashes }),
  });
  assert.equal(clashLine(reply(1)), "Skipped 1 of your own exercises: you already have one with that name. Its workouts keep the name they were saved with.");
  assert.equal(clashLine(reply(3)), "Skipped 3 of your own exercises: you already have ones with those names. Their workouts keep the names they were saved with.");
  assert.equal(clashLine(reply(0)), null);
  assert.equal(clashLine(reply()), null, "a server before SNW-127");
});
