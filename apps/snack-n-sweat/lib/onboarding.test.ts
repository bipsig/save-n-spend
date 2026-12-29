import { test } from "node:test";
import assert from "node:assert/strict";
import "../test/node";

const { buildSteps, progressOf, showsGetStarted } = require("@/lib/onboarding") as typeof import("@/lib/onboarding");

const NO_GOALS = { kcalTarget: null, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null };
const NONE = { meal: false, workout: false, weight: false, usualMeal: false };

test("five steps in order, none done for a new account, the first open one next", () => {
  const p = progressOf(buildSteps({ goals: NO_GOALS, firstSteps: NONE, queued: [] }));
  assert.deepEqual(p.steps.map((s) => s.key), ["goals", "meal", "workout", "weight", "usualMeal"]);
  assert.deepEqual(p.steps.map((s) => s.route), ["/goals", "/food-entry", "/workout-entry", "/add-weight", "/food-entry"]);
  assert.deepEqual([p.completed, p.total, p.share, p.next?.key, p.allDone], [0, 5, 0, "goals", false]);
});

test("each step ticks from its own data", () => {
  const one = (over: object) => buildSteps({ goals: NO_GOALS, firstSteps: NONE, queued: [], ...over }).filter((s) => s.done).map((s) => s.key);
  assert.deepEqual(one({ goals: { ...NO_GOALS, waterGlasses: 8 } }), ["goals"], "any one goal counts");
  assert.deepEqual(one({ goals: { ...NO_GOALS, workoutsPerWeek: 0 } }), ["goals"], "a goal of 0 is still a goal");
  assert.deepEqual(one({ firstSteps: { ...NONE, meal: true } }), ["meal"]);
  assert.deepEqual(one({ firstSteps: { ...NONE, workout: true } }), ["workout"]);
  assert.deepEqual(one({ firstSteps: { ...NONE, weight: true } }), ["weight"]);
  assert.deepEqual(one({ firstSteps: { ...NONE, usualMeal: true } }), ["usualMeal"]);
});

test("an entry waiting to sync counts, a failed one doesn't, and water never does", () => {
  const queued = [
    { kind: "meal", status: "queued" },
    { kind: "workout", status: "failed" },
    { kind: "weight", status: "queued" },
    { kind: "water", status: "queued" },
  ] as const;
  const p = progressOf(buildSteps({ goals: NO_GOALS, firstSteps: NONE, queued }));
  assert.deepEqual(p.steps.filter((s) => s.done).map((s) => s.key), ["meal", "weight"]);
  assert.equal(p.next?.key, "goals");
});

test("progress moves the next step on and retires the card at five of five", () => {
  const some = progressOf(buildSteps({ goals: { ...NO_GOALS, kcalTarget: 2000 }, firstSteps: { ...NONE, meal: true }, queued: [] }));
  assert.deepEqual([some.completed, some.share, some.next?.key], [2, 0.4, "workout"]);
  const all = progressOf(buildSteps({ goals: { ...NO_GOALS, kcalTarget: 2000 }, firstSteps: { meal: true, workout: true, weight: true, usualMeal: true }, queued: [] }));
  assert.deepEqual([all.allDone, all.next], [true, undefined]);
  assert.equal(showsGetStarted({ hidden: false, seenReady: true, allDone: true }), false);
});

test("the card shows only once this account's Hide has been read, and never after Hide", () => {
  assert.equal(showsGetStarted({ hidden: false, seenReady: true, allDone: false }), true);
  assert.equal(showsGetStarted({ hidden: false, seenReady: false, allDone: false }), false);
  assert.equal(showsGetStarted({ hidden: true, seenReady: true, allDone: false }), false);
});

test("the copy names no figure", () => {
  for (const s of buildSteps({ goals: NO_GOALS, firstSteps: NONE, queued: [] })) assert.doesNotMatch(`${s.label} ${s.hint}`, /\d/);
});
