import { test } from "node:test";
import assert from "node:assert/strict";
import { paceToSave } from "./paceToSave";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/paceToSave.test.ts

test("pace to save projects this month's own spending rate, not the budgeted categories' (gaps row 112)", () => {
  // ₹60,000 in, ₹15,000 spent in 10 days, 20 left: ₹1,500 a day for 20 more days.
  assert.equal(paceToSave(60_000_00, 15_000_00, 10, 20), 60_000_00 - 15_000_00 - 1_500_00 * 20);
  assert.equal(paceToSave(0, 0, 10, 20), 0);
  assert.equal(paceToSave(10_000_00, 3_000_00, 0, 30), 10_000_00 - 3_000_00 - 3_000_00 * 30, "never divides by zero");
});
