import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fake, relaunch } from "../test/node";

fake("expo-constants", { default: { expoConfig: {} } });

const READY = JSON.stringify({ ok: true, db: "connected" });
const CONNECTING = JSON.stringify({ ok: true, db: "connecting" });
let health = CONNECTING;
let pings = 0;
const realFetch = globalThis.fetch;

const load = () => {
  relaunch();
  return (require("@/store/connectivity") as typeof import("@/store/connectivity"));
};

/** Lets the fetch and its `.text()` settle after a timer fired. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  health = CONNECTING;
  pings = 0;
  globalThis.fetch = (async () => {
    pings++;
    return new Response(health, { status: 200 });
  }) as typeof fetch;
  mock.timers.enable({ apis: ["setInterval"] });
});

afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = realFetch;
});

test("only a 200 with the database connected reads as ready", () => {
  const { healthSaysReady } = load();
  assert.equal(healthSaysReady(200, READY), true);
  assert.equal(healthSaysReady(200, CONNECTING), false);
  assert.equal(healthSaysReady(503, JSON.stringify({ code: "paused" })), false);
  assert.equal(healthSaysReady(200, "<html>waking</html>"), false);
});

test("paused clears by itself within 30 s once the server is back, with no other request", async () => {
  const { useConnectivity } = load();
  useConnectivity.getState().reportPaused(true);
  mock.timers.tick(30_000);
  await settle();
  assert.equal(useConnectivity.getState().paused, true, "still connecting: stays paused");
  health = READY;
  mock.timers.tick(30_000);
  await settle();
  assert.equal(useConnectivity.getState().paused, false);
  const after = pings;
  mock.timers.tick(90_000);
  await settle();
  assert.equal(pings, after, "no more pings once it cleared");
});

test("in the background nothing is polled; coming back checks at once", async () => {
  const { useConnectivity } = load();
  useConnectivity.getState().reportPaused(true);
  useConnectivity.getState().setForeground(false);
  health = READY;
  mock.timers.tick(120_000);
  await settle();
  assert.equal(pings, 0);
  assert.equal(useConnectivity.getState().paused, true);
  useConnectivity.getState().setForeground(true);
  await settle();
  assert.equal(pings, 1);
  assert.equal(useConnectivity.getState().paused, false);
});

test("paused while already in the background starts no timer", async () => {
  const { useConnectivity } = load();
  useConnectivity.getState().setForeground(false);
  useConnectivity.getState().reportPaused(true);
  mock.timers.tick(120_000);
  await settle();
  assert.equal(pings, 0);
});
