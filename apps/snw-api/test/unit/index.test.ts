import "../env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

// What the host shim relies on, on the real package entry: createSnwApp hands back the one app,
// and unusable settings throw while the module loads.
test("index: createSnwApp returns the app, and a bad secret throws on import", () => {
    process.env.SNW_MONGO_URI = "mongodb://127.0.0.1:27017/";
    const index = require("../../src/index") as typeof import("../../src/index");
    const app = (require("../../src/app") as typeof import("../../src/app")).default;
    assert.equal(index.createSnwApp(), app);
    assert.equal(typeof index.connectSnwDB, "function");

    const bad = spawnSync(process.execPath, ["--require", "ts-node/register", "-e", 'require("./src/index")'], {
        cwd: path.resolve(__dirname, "../.."),
        env: { ...process.env, SNW_JWT_SECRET: "too-short" },
        encoding: "utf8",
    });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /SNW_JWT_SECRET is shorter than 32 bytes/);
});
