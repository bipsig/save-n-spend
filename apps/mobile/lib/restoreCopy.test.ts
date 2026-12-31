import { test } from "node:test";
import assert from "node:assert/strict";
import { restoreReplacesList } from "./restoreCopy";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/restoreCopy.test.ts

test("the restore confirm names categories and trips, which every restore wipes (gaps row 140)", () => {
  assert.equal(restoreReplacesList(), "account, category, transaction, budget, bill, goal, and trip");
});
