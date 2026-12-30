import { test } from "node:test";
import assert from "node:assert/strict";
import type { ApiErrorCode } from "@snack-n-sweat/types";
import { ApiError, errorFromResponse, offlineError, WAKING_MESSAGE } from "./api/error";
import { backoffMs, decide, PAUSED_FLOOR_MS, shouldQueue } from "./outboxPolicy";

const refusal = (status: number, code: ApiErrorCode, retryAfter: string | null = null) =>
  errorFromResponse(status, JSON.stringify({ success: false, statusCode: status, code, message: "Plain sentence", data: null, requestId: "7K2QXB" }), retryAfter);

test("no answer and a waking gateway retry with a doubling wait, up to five minutes", () => {
  assert.deepEqual(decide(offlineError(), 1), { kind: "retry", delayMs: 2_000, wait: false });
  assert.deepEqual(decide(offlineError(), 3), { kind: "retry", delayMs: 8_000, wait: false });
  assert.equal(backoffMs(30), 300_000);
  const waking = errorFromResponse(502, "<html>Render</html>", null);
  assert.equal(waking.message, WAKING_MESSAGE);
  assert.equal(decide(waking, 1).kind, "retry");
  assert.equal(decide(refusal(500, "internal"), 1).kind, "retry");
});

test("a paused server waits at least five minutes, and longer when it says so", () => {
  assert.deepEqual(decide(refusal(503, "paused"), 1), { kind: "retry", delayMs: PAUSED_FLOOR_MS, wait: true });
  assert.deepEqual(decide(refusal(503, "paused", "900"), 1), { kind: "retry", delayMs: 900_000, wait: true });
});

test("Retry-After from a limiter or a key in use is honoured", () => {
  assert.deepEqual(decide(refusal(429, "rate_limited", "60"), 1), { kind: "retry", delayMs: 60_000, wait: true });
  assert.deepEqual(decide(refusal(409, "idempotency_in_progress", "1"), 1), { kind: "retry", delayMs: 2_000, wait: true });
});

test("signed out, a closed account and a newer notice stop the queue untouched", () => {
  assert.deepEqual(decide(refusal(401, "unauthenticated"), 1), { kind: "stop" });
  assert.deepEqual(decide(refusal(403, "consent_update_required"), 1), { kind: "stop" });
  // A bug, not an answer: never mark a good entry failed for it.
  assert.deepEqual(decide(new TypeError("x is undefined"), 1), { kind: "stop" });
});

test("a clientId the server already has counts as synced", () => {
  assert.deepEqual(decide(refusal(409, "duplicate"), 1), { kind: "synced" });
});

test("a refusal fails that entry with the server's words", () => {
  for (const [status, code] of [[400, "invalid_input"], [409, "limit_reached"], [400, "invalid_reference"], [422, "idempotency_mismatch"]] as const) {
    assert.deepEqual(decide(refusal(status, code), 1), { kind: "failed", message: "Plain sentence", code });
  }
});

test("a save joins the queue only when the server couldn't take it, never on a refusal", () => {
  assert.equal(shouldQueue(offlineError()), true);
  assert.equal(shouldQueue(refusal(503, "paused")), true);
  assert.equal(shouldQueue(errorFromResponse(504, "", null)), true);
  assert.equal(shouldQueue(refusal(400, "invalid_input")), false);
  assert.equal(shouldQueue(refusal(429, "rate_limited", "30")), false);
  assert.equal(shouldQueue(refusal(401, "unauthenticated")), false);
  assert.equal(shouldQueue(new ApiError(500, "internal", "Something went wrong on our side")), false);
});
