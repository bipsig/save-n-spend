import { test } from "node:test";
import assert from "node:assert/strict";
import { fake, relaunch } from "../test/node";

const keychain = new Map<string, string>();
fake("expo-secure-store", {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
  deleteItemAsync: async (k: string) => void keychain.delete(k),
});

const load = () => (require("@/store/settings") as typeof import("@/store/settings")).useSettings;

test("Diagnostics is off on a new phone, and saved beside privacy mode", async () => {
  const settings = load();
  await settings.getState().hydrate();
  assert.equal(settings.getState().diagnostics, false);
  settings.getState().setDiagnostics(true);
  settings.getState().setPrivacyMode(true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(keychain.get("snw.settings") ?? "{}"), { privacyMode: true, diagnostics: true, appLock: false, autoLockSeconds: 60, progressView: "days", readMeals: true });

  relaunch();
  const again = load();
  await again.getState().hydrate();
  assert.equal(again.getState().diagnostics, true);
  assert.equal(again.getState().privacyMode, true);
});

test("a setting saved before Diagnostics existed still reads", async () => {
  keychain.set("snw.settings", JSON.stringify({ privacyMode: true }));
  relaunch();
  const settings = load();
  await settings.getState().hydrate();
  assert.equal(settings.getState().privacyMode, true);
  assert.equal(settings.getState().diagnostics, false);
  assert.equal(settings.getState().appLock, false);
  assert.equal(settings.getState().autoLockSeconds, 60);
  assert.equal(settings.getState().readMeals, true, "the meal reader is on by default (SNW-20)");
  assert.equal(settings.getState().hydrated, true);
});

test("Read meals with Apple Intelligence is kept on this phone when switched off (SNW-20)", async () => {
  keychain.delete("snw.settings");
  relaunch();
  const settings = load();
  await settings.getState().hydrate();
  settings.getState().setReadMeals(false);
  await new Promise((r) => setTimeout(r, 0));
  relaunch();
  const again = load();
  await again.getState().hydrate();
  assert.equal(again.getState().readMeals, false);
});

test("App lock and its delay are saved; a delay the app doesn't offer reads as the default", async () => {
  keychain.clear();
  relaunch();
  const settings = load();
  assert.equal(settings.getState().hydrated, false);
  await settings.getState().hydrate();
  settings.getState().setAppLock(true);
  settings.getState().setAutoLockSeconds(300);
  relaunch();
  const again = load();
  await again.getState().hydrate();
  assert.equal(again.getState().appLock, true);
  assert.equal(again.getState().autoLockSeconds, 300);

  keychain.set("snw.settings", JSON.stringify({ appLock: true, autoLockSeconds: 45 }));
  relaunch();
  const odd = load();
  await odd.getState().hydrate();
  assert.equal(odd.getState().autoLockSeconds, 60);
});

test("Progress's view is remembered per phone, Days first, and an unknown one reads as Days (SNW-69)", async () => {
  keychain.clear();
  relaunch();
  const settings = load();
  await settings.getState().hydrate();
  assert.equal(settings.getState().progressView, "days");
  settings.getState().setProgressView("weight");
  relaunch();
  const again = load();
  await again.getState().hydrate();
  assert.equal(again.getState().progressView, "weight");
  again.getState().setProgressView("nutrients");
  relaunch();
  const third = load();
  await third.getState().hydrate();
  assert.equal(third.getState().progressView, "nutrients", "SNW-67's third view");
  third.getState().setProgressView("exercises");
  relaunch();
  const fourth = load();
  await fourth.getState().hydrate();
  assert.equal(fourth.getState().progressView, "exercises", "SNW-120's fourth view");
  keychain.set("snw.settings", JSON.stringify({ progressView: "calories" }));
  relaunch();
  const odd = load();
  await odd.getState().hydrate();
  assert.equal(odd.getState().progressView, "days");
});
