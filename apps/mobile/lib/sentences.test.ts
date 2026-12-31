import { test } from "node:test";
import assert from "node:assert/strict";
import { sentences } from "./format/sentences";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/sentences.test.ts

test("a body that already ends with a full stop gets no second one (gaps row 225)", () => {
  assert.equal(sentences("Unread", "Goal reached", "₹5,000.00 saved.", "35 min ago"), "Unread. Goal reached. ₹5,000.00 saved. 35 min ago.");
  assert.equal(sentences("Over budget!", "Food is 120% of its limit"), "Over budget! Food is 120% of its limit.");
});

test("empty parts are left out", () => {
  assert.equal(sentences(null, "Bill due", "", undefined, "Today"), "Bill due. Today.");
  assert.equal(sentences(), "");
});
