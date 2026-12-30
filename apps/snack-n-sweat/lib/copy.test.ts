import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR } from "../test/node";

// Trust rules for the app's copy (design 7, 11.7): no advice or reward words, and the notice
// names no other company as a recipient.
const BANNED = /\b(healthy|unhealthy|ideal weight|earned|burn off|cheat meal|guilt)\b/i;

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });

test("no screen or copy file uses advice or reward words", () => {
  const offenders = ["app", "components", "lib", "data"]
    .flatMap((d) => files(join(ROOT_DIR, d)))
    .filter((f) => BANNED.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});

// No praise or judgement words (small-features design 1, SNW-72's brief). A Material glyph name
// (`auto-awesome`) isn't copy.
const PRAISE = /(?<![-\w])(great|well done|congrat\w*|amazing|awesome|proud|keep it up)\b/i;

test("no screen or copy file uses praise words", () => {
  const offenders = ["app", "components", "lib", "data"]
    .flatMap((d) => files(join(ROOT_DIR, d)))
    .filter((f) => PRAISE.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});

// SNW-30: deleting the account closes it and keeps the data, as in Save n Spend. Erasing is only
// by asking at the data-requests address.
test("no screen or copy says deleting the account erases data", () => {
  const ALLOWED = /Nothing is erased|erases nothing|have it erased/g;
  const offenders = ["app", "components", "lib", "data"]
    .flatMap((d) => files(join(ROOT_DIR, d)))
    .filter((f) => /\berase|can't be undone/i.test(readFileSync(f, "utf8").replace(ALLOWED, "")));
  assert.deepEqual(offenders, []);
});
