import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const { fieldFor, goalProblem, goalText, parseGoal, stepGoal } = require("./goals") as typeof import("./goals");
const { createWaterQueue, nextGlasses } = require("./water") as typeof import("./water");

const kcal = fieldFor("kcalTarget");
const weight = fieldFor("targetWeightG");
const water = fieldFor("waterGlasses");
const workouts = fieldFor("workoutsPerWeek");

test("steps stay inside the server's bounds and snap to the step", () => {
  assert.equal(stepGoal(kcal, null, 1), 1000, "unset starts at the minimum, never a suggested value");
  assert.equal(stepGoal(kcal, null, -1), 1000);
  assert.equal(stepGoal(kcal, 2000, 1), 2050);
  assert.equal(stepGoal(kcal, 5000, 1), 5000);
  assert.equal(stepGoal(kcal, 1000, -1), 1000);
  assert.equal(stepGoal(kcal, 2020, 1), 2050, "an off-step value snaps first");
  assert.equal(stepGoal(weight, 68000, -1), 67900);
  assert.equal(stepGoal(workouts, 14, 1), 14);
  assert.equal(stepGoal(water, 0, -1), 0);
});

test("typed goals are checked as the server checks them", () => {
  assert.equal(goalProblem(kcal, ""), null);
  assert.equal(goalProblem(kcal, "2000"), null);
  assert.equal(goalProblem(kcal, "2010"), "Use steps of 50");
  assert.equal(goalProblem(kcal, "900"), "Pick 1,000 to 5,000");
  assert.equal(goalProblem(kcal, "2k"), "Type a whole number");
  assert.equal(goalProblem(weight, "68.5"), null);
  assert.equal(goalProblem(weight, "68.55"), "Type a weight like 68.5");
  assert.equal(goalProblem(weight, "500"), "Pick 20.0 to 400.0 kg");
  assert.equal(goalProblem(water, "21"), "Pick 0 to 20");
  assert.deepEqual(parseGoal(weight, "68.5"), { ok: true, value: 68500 });
  assert.deepEqual(parseGoal(water, " "), { ok: true, value: null }, "empty is unset");
  assert.deepEqual(parseGoal(kcal, "2010"), { ok: false });
});

test("rows read in words, say Not set, and privacy mode keeps only the unit", () => {
  assert.equal(goalText(kcal, 2000, false), "2,000 kcal");
  assert.equal(goalText(workouts, 4, false), "4 a week");
  assert.equal(goalText(weight, 68000, false), "68.0 kg");
  assert.equal(goalText(water, 1, false), "1 glass");
  assert.equal(goalText(water, 8, false), "8 glasses");
  assert.equal(goalText(kcal, null, false), "Not set");
  assert.equal(goalText(kcal, 2000, true), "••• kcal");
  assert.equal(goalText(weight, 68000, true), "•• kg");
});

test("water stays between 0 and 40 glasses", () => {
  assert.equal(nextGlasses(0, -1), 0);
  assert.equal(nextGlasses(5, 1), 6);
  assert.equal(nextGlasses(40, 1), 40);
});

test("fast water taps send in order, and only the latest count after the one in flight", async () => {
  const sent: number[] = [];
  let release: () => void = () => {};
  let idle = 0;
  const q = createWaterQueue(
    (_day, g) => new Promise<void>((resolve) => { sent.push(g); release = resolve; }),
    () => assert.fail("no error"),
    () => { idle++; },
  );
  q.push("2026-12-28", 1);
  q.push("2026-12-28", 2);
  q.push("2026-12-28", 3);
  assert.deepEqual(sent, [1]);
  release();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(sent, [1, 3], "2 was replaced before it went");
  release();
  await new Promise((r) => setImmediate(r));
  assert.equal(idle, 1);
});

test("a failed water write reports once and drops what was waiting", async () => {
  const errors: unknown[] = [];
  let idle = 0;
  let fail: (e: Error) => void = () => {};
  const sent: number[] = [];
  const q = createWaterQueue(
    (_d, g) => new Promise<void>((_resolve, reject) => { sent.push(g); fail = reject; }),
    (e) => errors.push(e),
    () => { idle++; },
  );
  q.push("2026-12-28", 4);
  q.push("2026-12-28", 5);
  fail(new Error("offline"));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(sent, [4]);
  assert.equal(errors.length, 1);
  assert.equal(idle, 1);
});
