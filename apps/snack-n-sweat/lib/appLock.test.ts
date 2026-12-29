import { test } from "node:test";
import assert from "node:assert/strict";
import { relaunch } from "../test/node";

const load = () => {
  relaunch();
  return require("@/store/appLock") as typeof import("@/store/appLock");
};
const ON = { lockOn: true, signedIn: true };
const may = (lock: ReturnType<typeof load>) => lock.tapMayRoute({ locked: lock.useAppLock.getState().locked, signedIn: true, consentCurrent: true });

// SNW-62: a reminder tap that brings a warm app back is answered before the app reads as
// active again. The lock must already read "not unlocked" by then, whatever the delay.
for (const [delay, away] of [[0, 3], [60, 66]] as const) {
  test(`a tap arriving on the way back waits for the lock (Lock after ${delay} s, away ${away} s)`, () => {
    const lock = load();
    lock.decideAtBoot(false);
    assert.equal(may(lock), true, "unlocked and in front: a tap may route");

    lock.leftForeground(1_000, ON);
    assert.equal(lock.useAppLock.getState().locked, null);
    assert.equal(may(lock), false, "away with the lock on: the tap waits");

    lock.cameBack(1_000 + away * 1000, { ...ON, delaySeconds: delay });
    assert.equal(lock.useAppLock.getState().locked, true);
    assert.equal(may(lock), false, "the lock is up: the tap still waits");

    lock.unlocked();
    assert.equal(may(lock), true, "after Face ID the tap routes");
  });
}

test("back before the delay: no lock, and the waiting tap routes", () => {
  const lock = load();
  lock.decideAtBoot(false);
  lock.leftForeground(0, ON);
  lock.leftForeground(500, ON); // background after inactive keeps the first time
  lock.cameBack(25_000, { ...ON, delaySeconds: 60 });
  assert.equal(lock.useAppLock.getState().locked, false);
  assert.equal(may(lock), true);
});

test("with the lock off, or signed out, leaving never blocks a tap", () => {
  const lock = load();
  lock.decideAtBoot(false);
  lock.leftForeground(0, { lockOn: false, signedIn: true });
  assert.equal(may(lock), true);
  lock.cameBack(120_000, { lockOn: false, signedIn: true, delaySeconds: 0 });
  assert.equal(lock.useAppLock.getState().locked, false);
  lock.leftForeground(0, { lockOn: true, signedIn: false });
  assert.equal(lock.useAppLock.getState().locked, false);
});

test("before the launch decision nothing routes, and a return doesn't decide for it", () => {
  const lock = load();
  assert.equal(may(lock), false);
  lock.leftForeground(0, ON);
  lock.cameBack(100_000, { ...ON, delaySeconds: 0 });
  assert.equal(lock.useAppLock.getState().locked, null);
  lock.decideAtBoot(true);
  assert.equal(lock.useAppLock.getState().locked, true);
  lock.decideAtBoot(false);
  assert.equal(lock.useAppLock.getState().locked, true, "spent once per launch");
});

test("a standing lock stays up through another trip out, and lifts when the lock is turned off", () => {
  const lock = load();
  lock.decideAtBoot(true);
  lock.leftForeground(0, ON);
  lock.cameBack(1_000, { ...ON, delaySeconds: 300 });
  assert.equal(lock.useAppLock.getState().locked, true);
  lock.lifted();
  assert.equal(lock.useAppLock.getState().locked, false);
});

test("the tap also waits for sign-in and a current notice", () => {
  const lock = load();
  assert.equal(lock.tapMayRoute({ locked: false, signedIn: false, consentCurrent: true }), false);
  assert.equal(lock.tapMayRoute({ locked: false, signedIn: true, consentCurrent: false }), false);
});
