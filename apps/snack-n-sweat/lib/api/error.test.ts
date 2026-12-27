import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, errorFromResponse, isWaking, messageOf, readSuccessBody } from "./error";

test("the API's own error keeps its code, message, issues, reference and Retry-After", () => {
  const body = { success: false, statusCode: 400, code: "invalid_input", message: "A meal can have up to 20 items", issues: [{ path: "items", message: "Too many" }], data: null, requestId: "AB12CD" };
  const err = errorFromResponse(400, JSON.stringify(body), "30");
  assert.equal(err.code, "invalid_input");
  assert.equal(err.message, "A meal can have up to 20 items");
  assert.deepEqual(err.issues, [{ path: "items", message: "Too many" }]);
  assert.equal(err.requestId, "AB12CD");
  assert.equal(err.retryAfterS, 30);
});

test("503 paused is the API's, not the gateway's waking page", () => {
  const paused = errorFromResponse(503, JSON.stringify({ success: false, statusCode: 503, code: "paused", message: "Snack n Sweat is paused.", data: null, requestId: null }), null);
  assert.equal(paused.paused, true);
  assert.equal(isWaking(paused), false);
  const gateway = errorFromResponse(502, "<html>Bad gateway</html>", null);
  assert.equal(isWaking(gateway), true);
  assert.equal(gateway.paused, false);
});

test("a 2xx that isn't the envelope is unreadable; a 204 is null", () => {
  assert.deepEqual(readSuccessBody(200, "<html>portal</html>"), { ok: false });
  assert.deepEqual(readSuccessBody(204, ""), { ok: true, data: null });
  assert.deepEqual(readSuccessBody(200, JSON.stringify({ success: true, statusCode: 200, message: "OK", data: { a: 1 } })), { ok: true, data: { a: 1 } });
});

test("a screen shows the API's sentence, and a plain one for anything else", () => {
  assert.equal(messageOf(new ApiError(409, "duplicate", "That email already has an account")), "That email already has an account");
  assert.equal(messageOf(new Error("TypeError: x is undefined")), "Something went wrong on our side. Please try again");
});
