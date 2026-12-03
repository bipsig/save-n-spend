import { test } from "node:test";
import assert from "node:assert/strict";
import type { OutboxItem } from "./outbox";
import { pendingRows } from "./pendingRows";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/pendingRows.test.ts

const item = (clientId: string, status: OutboxItem["status"] = "queued", error?: string): OutboxItem =>
  ({ clientId, payload: { type: "expense", amount: 100, title: clientId }, createdAt: 1, status, ...(error ? { error } : {}) });

test("Home and Activity list queued rows alike: synced ones drop out, failed ones read failed (gaps row 94)", () => {
  const rows = pendingRows([item("a"), item("b", "failed", "Rejected"), item("c")], [{ clientId: "c" }, { clientId: null }, {}]);
  assert.deepEqual(rows.map((r) => [r.tx._id, r.tx.clientId, r.failed, r.error]), [["a", "a", false, null], ["b", "b", true, "Rejected"]]);
  assert.equal(rows[0].tx.title, "a");
  assert.deepEqual(pendingRows([], [{ clientId: "x" }]), []);
});
