import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// The welcome tour's flag (store/tour) and Get started's Hide (store/seen), against a fake keychain.
const keychain = new Map<string, string>();
let unreadable = false;
fake("expo-secure-store", {
  getItemAsync: async (k: string) => {
    if (unreadable) throw new Error("User interaction is not allowed.");
    return keychain.get(k) ?? null;
  },
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
  deleteItemAsync: async (k: string) => void keychain.delete(k),
});
fake("expo-constants", { default: { expoConfig: { version: "0.1.1" } } });

const { useTour, resetTourForTests } = require("@/store/tour") as typeof import("@/store/tour");
const { useWhatsNew, resetWhatsNewForTests } = require("@/store/whatsNew") as typeof import("@/store/whatsNew");
const { useSeen, seenKey } = require("@/store/seen") as typeof import("@/store/seen");
const { showsSheet } = require("@/lib/whatsNewGate") as typeof import("@/lib/whatsNewGate");

/** A launch: boot's order, What's new first. */
const launch = async () => {
  resetWhatsNewForTests();
  resetTourForTests();
  await useWhatsNew.getState().hydrate("0.1.1");
  await useTour.getState().hydrate();
  return useTour.getState().seen;
};
const settle = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  keychain.clear();
  unreadable = false;
});

test("a fresh install starts on slide 1, and again after quitting there", async () => {
  assert.equal(await launch(), false);
  assert.equal(keychain.get("snw.tour"), JSON.stringify({ seen: false }));
  // By now store/whatsNew has written its key, which alone would read as an upgrade.
  assert.ok(keychain.has("snw.whatsNew"));
  assert.equal(await launch(), false);
});

test("reaching the last slide marks it seen for every later launch", async () => {
  await launch();
  useTour.getState().markSeen();
  await settle();
  assert.equal(await launch(), true);
});

test("a phone that ran an earlier version skips the tour", async () => {
  keychain.set("snw.accessToken", "t");
  assert.equal(await launch(), true);
  keychain.clear();
  keychain.set("snw.whatsNew", JSON.stringify({ lastSeenVersion: "0.1.0" }));
  assert.equal(await launch(), true);
});

test("a keychain that can't be read skips the tour and writes nothing", async () => {
  unreadable = true;
  assert.equal(await launch(), true);
  assert.equal(keychain.has("snw.tour"), false);
});

test("the What's new sheet never shows over the tour, which is signed out and off the tabs", () => {
  assert.equal(showsSheet({ hasSheet: true, signedIn: false, consentCurrent: true, awake: true, onTabs: false, unlocked: true }), false);
});

test("Hide is kept per account on this phone", async () => {
  await useSeen.getState().hydrate("a1");
  assert.deepEqual([useSeen.getState().userId, useSeen.getState().getStartedHidden], ["a1", false]);
  useSeen.getState().hideGetStarted();
  await settle();
  assert.deepEqual(JSON.parse(keychain.get(seenKey("a1"))!), { getStartedHidden: true, weekCardHidden: null, dismissed: {} });

  await useSeen.getState().hydrate("b2");
  assert.deepEqual([useSeen.getState().userId, useSeen.getState().getStartedHidden], ["b2", false], "another account still sees it");
  await useSeen.getState().hydrate("a1");
  assert.equal(useSeen.getState().getStartedHidden, true, "and the first stays hidden");
});

test("a switch of account during a read keeps the later account", async () => {
  keychain.set(seenKey("a1"), JSON.stringify({ getStartedHidden: true }));
  useSeen.setState({ userId: null, getStartedHidden: false });
  const first = useSeen.getState().hydrate("a1");
  const second = useSeen.getState().hydrate("c3");
  await Promise.all([first, second]);
  assert.deepEqual([useSeen.getState().userId, useSeen.getState().getStartedHidden], ["c3", false]);
});
