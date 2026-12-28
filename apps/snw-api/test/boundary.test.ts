import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { snwConnection } from "../src/config/db";

// snw-api stands alone: nothing here imports Save n Spend, and models are built only on
// snw-api's own connection, each in a collection named snw_*. The other direction (apps/api imports only through snwHost.ts) is
// checked in apps/api.

const ROOT = path.resolve(__dirname, "..");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === "dist" ? [] : files(p);
    return /\.(ts|cjs|js)$/.test(e.name) ? [p] : [];
});
const specifiers = (text: string): string[] => [...text.matchAll(/(?:from\s+|require\(\s*|import\(\s*|import\s+)["']([^"']+)["']/g)].map((m) => m[1]);

test("nothing under apps/snw-api imports Save n Spend", () => {
    const bad: string[] = [];
    for (const f of [...files(path.join(ROOT, "src")), ...files(path.join(ROOT, "test"))]) {
        for (const s of specifiers(fs.readFileSync(f, "utf8"))) {
            const resolved = s.startsWith(".") ? path.resolve(path.dirname(f), s) : s;
            const outside = s.startsWith(".") && !resolved.startsWith(ROOT + path.sep);
            if (outside || /^@save-n-spend\//.test(s) || /apps\/(api|mobile|snack-n-sweat)(\/|$)/.test(s)) bad.push(`${path.relative(ROOT, f)}: ${s}`);
        }
    }
    assert.deepEqual(bad, []);
});

// Render runs dist/ with no build of packages/snw-types, so the contract must vanish at compile time.
test("@snack-n-sweat/types holds only types and is imported only with import type", () => {
    const contract = fs.readFileSync(require.resolve("@snack-n-sweat/types"), "utf8");
    const values = contract.split("\n").filter((l) => /^export\s/.test(l) && !/^export (type|interface) /.test(l));
    assert.deepEqual(values, []);
    const bad: string[] = [];
    for (const f of files(path.join(ROOT, "src"))) {
        for (const m of fs.readFileSync(f, "utf8").matchAll(/\b(import|export)\b([^;"']*?)from\s*["']@snack-n-sweat\/types["']/g)) {
            if (!/^\s+type\b/.test(m[2])) bad.push(path.relative(ROOT, f));
        }
    }
    assert.deepEqual(bad, []);
});

test("models use snwConnection.model, never mongoose.model or mongoose.connect", () => {
    const bad: string[] = [];
    for (const f of files(path.join(ROOT, "src"))) {
        const text = fs.readFileSync(f, "utf8");
        if (/mongoose\.(model|connect)\s*[<(]/.test(text) || /\bconnection\.(model|useDb)\s*[<(]/.test(text.replace(/snwConnection\./g, ""))) bad.push(path.relative(ROOT, f));
    }
    assert.deepEqual(bad, []);
    for (const f of files(path.join(ROOT, "src/models"))) {
        assert.match(fs.readFileSync(f, "utf8"), /snwConnection\.model</, path.relative(ROOT, f));
    }
});

test("every model is on snwConnection and every collection name starts with snw_", () => {
    const modelFiles = files(path.join(ROOT, "src/models"));
    for (const f of modelFiles) require(f);
    const names = snwConnection.modelNames();
    assert.equal(names.length, modelFiles.length, "one model per file in src/models");
    assert.deepEqual(mongoose.modelNames(), [], "nothing on mongoose's default connection");
    const bad = names.map((n) => snwConnection.model(n).collection.collectionName).filter((c) => !/^snw_[a-z]+$/.test(c));
    assert.deepEqual(bad, []);
});

test("the package declares no Save n Spend dependency", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    assert.deepEqual(names.filter((n) => n.startsWith("@save-n-spend/")), []);
    assert.equal(pkg.name, "@snack-n-sweat/api");
});
