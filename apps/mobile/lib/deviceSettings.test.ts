import { test } from "node:test";
import assert from "node:assert/strict";
import { fake, relaunch } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/deviceSettings.test.ts
//
// Gaps row 184: every device setting survives a relaunch, the Diagnostics switch included.

const disk = new Map<string, unknown>();
fake("@/lib/deviceStore", {
  readJson: async (key: string) => disk.get(key) ?? null,
  writeJson: async (key: string, value: unknown) => { disk.set(key, JSON.parse(JSON.stringify(value))); },
});

const launch = () => {
  relaunch();
  return (require("../store/settings") as typeof import("../store/settings")).useSettings;
};

test("Diagnostics and every other setting are still set after a relaunch", async () => {
  const first = launch();
  await first.getState().hydrate();
  first.getState().update({ diagnostics: true });
  first.getState().update({ homePeriod: "year", autoLockSeconds: 300 });

  const next = launch();
  await next.getState().hydrate();
  const { diagnostics, homePeriod, autoLockSeconds, privacyMode, appLock } = next.getState();
  assert.deepEqual({ diagnostics, homePeriod, autoLockSeconds, privacyMode, appLock }, { diagnostics: true, homePeriod: "year", autoLockSeconds: 300, privacyMode: false, appLock: false });
  assert.equal("peeking" in (disk.get("sns.deviceSettings") as object), false);
});

test("settings are stored with their shape version, and a 2.9.1 blob with none still loads (gaps row 178)", async () => {
  disk.set("sns.deviceSettings", { privacyMode: true, appLock: false, autoLockSeconds: 0, diagnostics: false, homePeriod: "all" });
  const app = launch();
  await app.getState().hydrate();
  assert.equal(app.getState().privacyMode, true);
  assert.equal(app.getState().homePeriod, "all");
  assert.equal("v" in app.getState(), false);
  app.getState().update({ appLock: true });
  const { SETTINGS_VERSION } = require("../store/settings") as typeof import("../store/settings");
  assert.deepEqual(disk.get("sns.deviceSettings"), { privacyMode: true, appLock: true, autoLockSeconds: 0, diagnostics: false, homePeriod: "all", v: SETTINGS_VERSION });
});
