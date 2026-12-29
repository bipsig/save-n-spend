import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR, fake, relaunch } from "../test/node";

const { RELEASES } = require("@/data/releaseNotes") as typeof import("@/data/releaseNotes");
const { compareVersions, MAX_HIGHLIGHTS, highlightsOf } = require("@/lib/whatsNew") as typeof import("@/lib/whatsNew");

const appVersion = JSON.parse(readFileSync(join(ROOT_DIR, "app.json"), "utf8")).expo.version as string;

/** `/help` → app/(app)/help.tsx or app/help.tsx, groups being invisible in an href. */
const routeExists = (href: string): boolean => {
  const path = href.split("?")[0].replace(/^\//, "");
  return ["", "(app)", "(app)/(tabs)", "(auth)"].some((group) => {
    const base = join(ROOT_DIR, "app", group, path);
    return existsSync(`${base}.tsx`) || existsSync(join(base, "index.tsx"));
  });
};

test("newest first, one entry per version, builds rising", () => {
  for (let i = 1; i < RELEASES.length; i++) {
    assert.ok(compareVersions(RELEASES[i - 1].version, RELEASES[i].version) > 0, RELEASES[i].version);
    assert.ok(RELEASES[i - 1].build > RELEASES[i].build, RELEASES[i].version);
  }
});

test("the installed version has notes", () => {
  assert.ok(RELEASES.some((r) => compareVersions(r.version, appVersion) === 0), appVersion);
});

test("every link opens a screen that exists, and no release has more than three highlights", () => {
  for (const r of RELEASES) {
    assert.ok(r.notes.filter((n) => n.highlight).length <= MAX_HIGHLIGHTS, r.version);
    assert.ok(highlightsOf(r).length <= MAX_HIGHLIGHTS);
    for (const n of r.notes) if (n.link) assert.ok(routeExists(n.link), `${r.version}: ${n.link}`);
  }
});

test("notes never carry a figure, and each title is one sentence", () => {
  for (const r of RELEASES) {
    for (const n of r.notes) {
      assert.doesNotMatch(`${n.title} ${n.detail ?? ""}`, /\d|kcal|\bkg\b/, n.title);
      assert.match(n.title, /^[^.]+\.$/, n.title);
    }
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test("store: a fresh install sees nothing; an upgrade from 0.1.x starts from the version before", async () => {
  const keychain = new Map<string, string>();
  fake("expo-secure-store", {
    getItemAsync: async (k: string) => keychain.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
    deleteItemAsync: async (k: string) => void keychain.delete(k),
  });
  fake("expo-constants", { __esModule: true, default: { expoConfig: { version: "0.2.0" } } });
  const load = () => require("@/store/whatsNew") as typeof import("@/store/whatsNew");

  relaunch();
  let s = load();
  await s.useWhatsNew.getState().hydrate("0.2.0");
  assert.deepEqual([s.useWhatsNew.getState().freshInstall, s.useWhatsNew.getState().lastSeenVersion], [true, "0.2.0"]);

  keychain.clear();
  keychain.set("snw.accessToken", "token");
  relaunch();
  s = load();
  await s.useWhatsNew.getState().hydrate("0.2.0");
  assert.deepEqual([s.useWhatsNew.getState().freshInstall, s.useWhatsNew.getState().lastSeenVersion], [false, "0.1.1"]);
  assert.deepEqual(JSON.parse(keychain.get("snw.whatsNew")!), { lastSeenVersion: "0.1.1" });

  s.useWhatsNew.getState().markSeen("0.2.0");
  s.useWhatsNew.getState().markSeen("0.1.0");
  assert.equal(s.useWhatsNew.getState().lastSeenVersion, "0.2.0", "never backwards");

  relaunch();
  s = load();
  await s.useWhatsNew.getState().hydrate("0.2.0");
  assert.equal(s.useWhatsNew.getState().lastSeenVersion, "0.2.0");
});
