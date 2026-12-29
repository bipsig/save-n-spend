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
  assert.deepEqual(JSON.parse(keychain.get("snw.settings") ?? "{}"), { privacyMode: true, diagnostics: true });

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
});
