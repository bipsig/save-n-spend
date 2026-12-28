import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";

// Save n Spend's API and Snack n Sweat's (apps/snw-api) share a process but not code. The one
// way across is the shim in src/snwHost.ts, which requires `@snack-n-sweat/api` at run time.

const API = path.resolve(__dirname, "..");
const SNW_API = path.resolve(API, "../snw-api");

const files = (dir: string): string[] => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ["node_modules", "dist", "coverage"].includes(e.name) ? [] : files(p);
    return /\.(ts|cts|mts|js|cjs|mjs)$/.test(e.name) ? [p] : [];
});
const specifiers = (text: string): string[] =>
    [...text.matchAll(/(?:from\s+|require\(\s*|import\(\s*|import\s+)["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
const outside = (file: string, spec: string, root: string): boolean =>
    spec.startsWith(".") && !path.resolve(path.dirname(file), spec).startsWith(root + path.sep);

const SNW_SPEC = /^@snack-n-sweat\/|(^|\/)snw-api(\/|$)|apps\/(snw-api|snack-n-sweat)(\/|$)/;
const SHIM = path.join(API, "src", "snwHost.ts");

test("nothing under apps/api reaches snw-api except the shim's one require", () => {
    const bad: string[] = [];
    for (const f of ["src", "scripts", "test"].flatMap((d) => files(path.join(API, d)))) {
        for (const s of specifiers(fs.readFileSync(f, "utf8"))) {
            if (SNW_SPEC.test(s) || outside(f, s, API)) bad.push(`${path.relative(API, f)}: ${s}`);
        }
    }
    assert.deepEqual(bad, ["src/snwHost.ts: @snack-n-sweat/api"]);

    // In the shim it is a run-time require, never an import (a type import would need snw-api's
    // build for apps/api to compile).
    const shim = fs.readFileSync(SHIM, "utf8");
    assert.equal([...shim.matchAll(/require\(\s*'@snack-n-sweat\/api'\s*\)/g)].length, 1);
    assert.doesNotMatch(shim, /\bimport\b[^;]*['"`]@snack-n-sweat/);
    assert.doesNotMatch(shim, /\bimport\(/);

    const pkg = JSON.parse(fs.readFileSync(path.join(API, "package.json"), "utf8"));
    assert.deepEqual(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((n) => n.startsWith("@snack-n-sweat/")), []);
});

test("nothing under apps/snw-api reaches Save n Spend", () => {
    const found = files(path.join(SNW_API, "src"));
    assert.ok(found.length > 0, "apps/snw-api/src has no files");
    const bad: string[] = [];
    for (const f of [...found, ...files(path.join(SNW_API, "test"))]) {
        for (const s of specifiers(fs.readFileSync(f, "utf8"))) {
            if (/^@save-n-spend\//.test(s) || /apps\/(api|mobile)(\/|$)/.test(s) || outside(f, s, SNW_API)) bad.push(`${path.relative(SNW_API, f)}: ${s}`);
        }
    }
    assert.deepEqual(bad, []);
});
