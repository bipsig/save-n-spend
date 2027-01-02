// SNW-20, design 5.5: meals are read on this iPhone only. @react-native-ai/apple can also send a
// prompt to Apple's servers (Private Cloud Compute); the app must never name that model, turn on
// its entitlement, or leave the reader's model unset.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR } from "../../test/node";

// Spelled in parts so this file doesn't match itself.
const CLOUD = new RegExp(["private", "cloud", "compute"].join("[-_ ]?"), "i");

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules" || name === "ios" || name === "build") return [];
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|js|cjs|json)$/.test(name) && path !== __filename ? [path] : [];
  });

test("no app code, plugin or config names the Private Cloud Compute model", () => {
  const scanned = [...["app", "components", "lib", "store", "plugins", "data"].flatMap((d) => files(join(ROOT_DIR, d))), join(ROOT_DIR, "app.json"), join(ROOT_DIR, "package.json")];
  assert.ok(scanned.length > 100, "the scan reached the app's code");
  const offenders = scanned.filter((f) => CLOUD.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});

test("the reader always asks for the on-device model by name", () => {
  const src = readFileSync(join(ROOT_DIR, "lib", "food", "appleReader.ts"), "utf8");
  assert.match(src, /const ON_DEVICE = 'system' as const/);
  const calls = src.match(/(languageModel|getModelInfo)\(\{[^}]*\}/g) ?? [];
  assert.ok(calls.length >= 3);
  for (const call of calls) assert.match(call, /model: ON_DEVICE/, call);
});

test("the package's config plugin is not added, so its cloud entitlement can't be switched on", () => {
  const plugins = (JSON.parse(readFileSync(join(ROOT_DIR, "app.json"), "utf8")).expo.plugins as unknown[]).map((p) => (Array.isArray(p) ? p[0] : p));
  assert.equal(plugins.includes("@react-native-ai/apple"), false);
});
