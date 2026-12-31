import { test } from "node:test";
import assert from "node:assert/strict";
import { holdingLabelFor } from "./holdLabel";

test("SNS-66: a hold says the action it confirms, not always delete", () => {
  assert.equal(holdingLabelFor("Restore"), "Keep holding to restore…");
  assert.equal(holdingLabelFor("Delete my account"), "Keep holding to delete…");
  assert.equal(holdingLabelFor("  "), "Keep holding…");
});
