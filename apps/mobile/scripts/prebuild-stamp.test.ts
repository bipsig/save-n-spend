import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The script run as build-ipa.sh runs it, on a copy of the repo's shape: <root>/package-lock.json
// and <root>/apps/app/{package.json, app.json, plugins/, scripts/prebuild-stamp.sh}.
let root = "";
let app = "";
const stamp = (cmd: "why" | "record") => execFileSync("bash", [join(app, "scripts/prebuild-stamp.sh"), cmd], { encoding: "utf8" }).trim();

beforeEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = mkdtempSync(join(tmpdir(), "sns-stamp-"));
  app = join(root, "apps/app");
  mkdirSync(join(app, "scripts"), { recursive: true });
  mkdirSync(join(app, "plugins"));
  copyFileSync(join(__dirname, "prebuild-stamp.sh"), join(app, "scripts/prebuild-stamp.sh"));
  writeFileSync(join(root, "package-lock.json"), "{}");
  writeFileSync(join(app, "package.json"), "{}");
  writeFileSync(join(app, "app.json"), "{}");
  writeFileSync(join(app, "plugins/withSceneLifecycle.js"), "module.exports = (c) => c");
});

test("no ios/, or an ios/ with no record, needs a prebuild", () => {
  assert.equal(stamp("why"), "ios/ missing");
  mkdirSync(join(app, "ios"));
  assert.equal(stamp("why"), "ios/ has no record of what it was made from");
  stamp("record");
  assert.equal(stamp("why"), "");
});

for (const changed of ["plugins/withSceneLifecycle.js", "../../package-lock.json", "package.json", "app.json"]) {
  test(`a change to ${changed.replace("../../", "the root ")} needs a prebuild`, () => {
    mkdirSync(join(app, "ios"));
    stamp("record");
    writeFileSync(join(app, changed), '{"changed":true}');
    assert.match(stamp("why"), /changed since the last prebuild/);
  });
}

test("a new plugin file needs a prebuild", () => {
  mkdirSync(join(app, "ios"));
  stamp("record");
  writeFileSync(join(app, "plugins/withMore.js"), "module.exports = (c) => c");
  assert.match(stamp("why"), /changed since the last prebuild/);
});

test("touched files with the same content (git checkout) need none", () => {
  mkdirSync(join(app, "ios"));
  stamp("record");
  const later = new Date(Date.now() + 60_000);
  for (const f of ["package.json", "app.json", "plugins/withSceneLifecycle.js", "../../package-lock.json"]) utimesSync(join(app, f), later, later);
  assert.equal(stamp("why"), "");
});
