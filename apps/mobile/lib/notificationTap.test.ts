import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCK_SETTLE_MS, tapNavigation, tapWait } from "./notifications";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/notificationTap.test.ts

test("a tap waits while App Lock is up or not yet decided, and while the app is away (gaps row 270)", () => {
  assert.equal(tapWait({ locked: true, active: true, sinceActiveMs: 10_000 }), null);
  assert.equal(tapWait({ locked: null, active: true, sinceActiveMs: 10_000 }), null);
  assert.equal(tapWait({ locked: false, active: false, sinceActiveMs: 10_000 }), null);
});

test("right after coming back, a tap gives the lock time to go up before it opens", () => {
  assert.equal(tapWait({ locked: false, active: true, sinceActiveMs: 100 }), LOCK_SETTLE_MS - 100);
  assert.equal(tapWait({ locked: false, active: true, sinceActiveMs: LOCK_SETTLE_MS }), 0);
});

test("a tap for the screen already on top doesn't stack a second copy (gaps row 276)", () => {
  assert.deepEqual(tapNavigation("/bills", "/bills"), { kind: "stay" });
  assert.deepEqual(tapNavigation("/bills", "/bills?suggestions=1"), { kind: "setParams", params: { suggestions: "1" } });
  assert.deepEqual(tapNavigation("/insights", "/(tabs)/insights"), { kind: "stay" });
  assert.deepEqual(tapNavigation("/warranties", "/warranties?txn=a%2Fb"), { kind: "setParams", params: { txn: "a/b" } });
  assert.deepEqual(tapNavigation("/", "/bills"), { kind: "push" });
  assert.deepEqual(tapNavigation("/budget", "/goals"), { kind: "push" });
});

test("a budget alert opens the month its spend belongs to (gaps row 174)", () => {
  const { routeFor } = require("./notifications") as typeof import("./notifications");
  assert.equal(routeFor({ screen: "budget", id: "b1", month: "2026-09" } as never), "/budget?month=2026-09");
  assert.equal(routeFor({ screen: "budget", id: "b1" }), "/budget");
  assert.equal(routeFor({ screen: "budget", month: "../x" } as never), "/budget");
});

test("a bill or goal notification opens its list scrolled to that item (gaps row 174)", () => {
  const { routeFor } = require("./notifications") as typeof import("./notifications");
  assert.equal(routeFor({ screen: "bills", id: "6a0025e82e5c0588114cc336" }), "/bills?focus=6a0025e82e5c0588114cc336");
  assert.equal(routeFor({ screen: "goals", id: "6a0025e82e5c0588114cc337" }), "/goals?focus=6a0025e82e5c0588114cc337");
  assert.equal(routeFor({ screen: "bills", id: "suggestions" }), "/bills?suggestions=1");
  assert.equal(routeFor({ screen: "bills" }), "/bills");
  assert.equal(routeFor({ screen: "goals" }), "/goals");
  assert.equal(routeFor({ screen: "goals", id: "a&b=c" }), "/goals?focus=a%26b%3Dc");
  // Bills already on top: the tap hands the screen the new focus instead of stacking a copy.
  assert.deepEqual(tapNavigation("/bills", "/bills?focus=b1"), { kind: "setParams", params: { focus: "b1" } });
});
