import "../env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { assertSnwDbConfig, connectSnwDB, isSnwReady, resolveSnwDbName, resolveSnwUri, snwDbNameProblem } from "../../src/config/db";
import { snwEnvProblems } from "../../src/config/env";

test("the database name: SNW_DB_NAME wins, else prod in production and dev elsewhere", () => {
    assert.equal(resolveSnwDbName({ NODE_ENV: "production" }), "snack-n-sweat-prod");
    assert.equal(resolveSnwDbName({ NODE_ENV: "development" }), "snack-n-sweat-dev");
    assert.equal(resolveSnwDbName({}), "snack-n-sweat-dev");
    assert.equal(resolveSnwDbName({ NODE_ENV: "production", SNW_DB_NAME: "snack-n-sweat-test-a1" }), "snack-n-sweat-test-a1");
});

test("the name guard allows only Snack n Sweat's own databases", () => {
    assert.equal(snwDbNameProblem("snack-n-sweat-dev", {}), null);
    assert.equal(snwDbNameProblem("snack-n-sweat-test-123-ab12", {}), null);
    assert.equal(snwDbNameProblem("snack-n-sweat-prod", { NODE_ENV: "production" }), null);
    for (const name of ["save-n-spend-prod", "save-n-spend-dev", "admin", "test", "snack-n-sweat", "snack-n-sweat-dev2", "snack-n-sweat-test-", "snack-n-sweat-test-A", "t-1-abc", "Snack-n-sweat-dev"]) {
        assert.ok(snwDbNameProblem(name, { NODE_ENV: "production" }), name);
        assert.ok(snwDbNameProblem(name, {}), name);
    }
    assert.match(snwDbNameProblem("snack-n-sweat-prod", { NODE_ENV: "development" }) ?? "", /only used with NODE_ENV=production/);
});

test("SNW_MONGO_URI is used only on this machine", () => {
    assert.equal(resolveSnwUri({ SNW_MONGO_URI: "mongodb://127.0.0.1:27020/?replicaSet=r" }), "mongodb://127.0.0.1:27020/?replicaSet=r");
    assert.equal(resolveSnwUri({ SNW_MONGO_URI: "mongodb://localhost:27020" }), "mongodb://localhost:27020");
    for (const uri of ["mongodb+srv://u:p@cluster0.example.net", "mongodb://u:p@db.example.net:27017", "mongodb://127.0.0.1.example.net:27017", "mongodb://localhost.evil:1"]) {
        assert.throws(() => resolveSnwUri({ SNW_MONGO_URI: uri }), /127\.0\.0\.1 or localhost/, uri);
    }
    assert.throws(() => resolveSnwUri({}), /SNW_DB_USERNAME and SNW_DB_PASSWORD/);
    assert.match(resolveSnwUri({ SNW_DB_USERNAME: "snw-dev", SNW_DB_PASSWORD: "p@ss/word" }), /^mongodb:\/\/snw-dev:p%40ss%2Fword@/);
});

test("a refused name never opens a connection", async () => {
    const env = { SNW_MONGO_URI: "mongodb://127.0.0.1:1", SNW_DB_NAME: "save-n-spend-prod" };
    assert.throws(() => assertSnwDbConfig(env), /Refusing database/);
    await assert.rejects(connectSnwDB({ env }), /Refusing database/);
    assert.equal(isSnwReady(), false);
    await assert.rejects(connectSnwDB({ env: { SNW_MONGO_URI: "mongodb://127.0.0.1:1", NODE_ENV: "development", SNW_DB_NAME: "snack-n-sweat-prod" } }), /Refusing database/);
    // The servers' form logs and returns instead of rejecting, and stays closed.
    await connectSnwDB({ env, retryForever: true });
    assert.equal(isSnwReady(), false);
});

test("the secret must be set, at least 32 bytes, and not Save n Spend's", () => {
    const good = "x".repeat(32);
    assert.deepEqual(snwEnvProblems({ SNW_JWT_SECRET: good }), []);
    assert.deepEqual(snwEnvProblems({ SNW_JWT_SECRET: good, JWT_SECRET: "y".repeat(40) }), []);
    assert.match(snwEnvProblems({}).join(), /not set/);
    assert.match(snwEnvProblems({ SNW_JWT_SECRET: "x".repeat(31) }).join(), /shorter than 32/);
    assert.match(snwEnvProblems({ SNW_JWT_SECRET: good, JWT_SECRET: good }).join(), /same as JWT_SECRET/);
    assert.match(snwEnvProblems({ SNW_JWT_SECRET: good, SNW_SALT_ROUNDS: "3" }).join(), /SNW_SALT_ROUNDS/);
});
