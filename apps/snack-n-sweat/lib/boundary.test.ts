import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT_DIR } from "../test/node";

// Snack n Sweat shares no code with Save n Spend (design 6.3, D9): it copies patterns, never imports.
const FORBIDDEN = [/apps\/mobile/, /apps\/api/, /apps\/snw-api/, /@save-n-spend\//, /@snack-n-sweat\/api/, /\.\.\/\.\.\/(mobile|api|snw-api)\b/];
const SKIP = new Set(["node_modules", "ios", "android", ".expo", "build", "dist"]);

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx|js)$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });

const specifiers = (code: string): string[] =>
  [...code.matchAll(/(?:from\s+|require\(\s*|import\(\s*)["']([^"']+)["']/g)].map((m) => m[1]);

test("nothing in the app imports Save n Spend or snw-api", () => {
  const offenders = sources(ROOT_DIR).flatMap((file) =>
    specifiers(readFileSync(file, "utf8"))
      .filter((spec) => FORBIDDEN.some((re) => re.test(spec)))
      .map((spec) => `${relative(ROOT_DIR, file)}: ${spec}`),
  );
  assert.deepEqual(offenders, []);
});

test("the check sees import, require and dynamic import", () => {
  assert.deepEqual(specifiers(`import a from "x"\nconst b = require('y')\nawait import("z")`), ["x", "y", "z"]);
});
