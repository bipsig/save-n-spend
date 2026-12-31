import { test } from "node:test";
import assert from "node:assert/strict";
import { DEV_DB, MADE_UP_EMAIL, refusal } from "./seed";

test("refusal: production, or any database name with prod in it, is refused; erasing runs on the dev database only", () => {
    assert.equal(refusal("development", DEV_DB), null);
    assert.equal(refusal(undefined, DEV_DB, { devOnly: true }), null);
    for (const [env, db] of [["production", DEV_DB], ["development", "save-n-spend-prod"], ["development", "Save-N-Spend-PROD"], [undefined, "snack-n-sweat-prod"], ["test", "prod-copy"]] as const) {
        assert.match(refusal(env, db) ?? "", /production/, `${env} ${db}`);
        assert.match(refusal(env, db, { devOnly: true }) ?? "", /production/, `${env} ${db}`);
    }
    assert.match(refusal("development", "snack-n-sweat-dev", { devOnly: true }) ?? "", /only runs on save-n-spend-dev/);
    assert.equal(refusal("development", "snack-n-sweat-dev"), null, "the seed itself keeps its old rule");
});

test("made-up accounts: only emails ending @example.test", () => {
    for (const e of ["a@example.test", "limits-x1-ab@EXAMPLE.TEST"]) assert.ok(MADE_UP_EMAIL.test(e), e);
    for (const e of ["someone@gmail.com", "a@example.test.com", "a@example.tests", "example.test@gmail.com", "a@notexample.testx"]) assert.ok(!MADE_UP_EMAIL.test(e), e);
});
