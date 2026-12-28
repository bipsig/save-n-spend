import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("expo-constants", { default: { expoConfig: {} } });
const { readPing, useWake } = require("@/store/wake") as typeof import("@/store/wake");
const { useConnectivity } = require("@/store/connectivity") as typeof import("@/store/connectivity");

const PAUSED = JSON.stringify({ success: false, statusCode: 503, code: "paused", message: "Snack n Sweat is paused.", data: null, requestId: "R1" });

afterEach(() => {
  useWake.setState({ phase: "probing", attempt: 0 });
  useConnectivity.setState({ paused: false, offline: false });
});

test("only snw-api's own 503 paused body reads as paused", () => {
  assert.equal(readPing(503, PAUSED), "paused");
  assert.equal(readPing(200, JSON.stringify({ ok: true })), "up");
  assert.equal(readPing(503, "<html>Service waking</html>"), "up");
  assert.equal(readPing(502, "Bad gateway"), "up");
});

test("a paused server stops the gate at once: one ping, no waking retries, paused flag set", async () => {
  let pings = 0;
  globalThis.fetch = (async () => {
    pings++;
    return new Response(PAUSED, { status: 503 });
  }) as typeof fetch;
  await useWake.getState().probe();
  assert.equal(useWake.getState().phase, "paused");
  assert.equal(pings, 1);
  assert.equal(useConnectivity.getState().paused, true);
});

test("a server that answers is awake and clears the paused flag", async () => {
  useConnectivity.setState({ paused: true });
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;
  await useWake.getState().retry();
  assert.equal(useWake.getState().phase, "awake");
  assert.equal(useConnectivity.getState().paused, false);
});
