import { test } from "node:test";
import assert from "node:assert/strict";
import { weightProblem, weightToGrams } from "./weight";

test("a typed weight is grams, with a comma or a dot", () => {
  assert.equal(weightToGrams("71.4"), 71400);
  assert.equal(weightToGrams("71,4"), 71400);
  assert.equal(weightToGrams(" 68 "), 68000);
  assert.equal(weightToGrams("70.25"), 70250);
});

test("outside 20 to 400 kg, or not a number, is refused with a plain message", () => {
  assert.equal(weightToGrams("19.9"), null);
  assert.equal(weightToGrams("401"), null);
  assert.equal(weightToGrams("7l"), null);
  assert.equal(weightProblem("7l"), "Enter a weight from 20 to 400 kg, like 71.4");
  assert.equal(weightProblem(""), null);
});
