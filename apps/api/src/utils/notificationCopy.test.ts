import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import path from "path";
import * as shared from "@save-n-spend/types";
import * as copy from "./notificationCopy";

test("the API's notification copy is the app's file, byte for byte (gaps row 84)", () => {
    const app = readFileSync(path.resolve(__dirname, "../../../../packages/types/src/notificationCopy.ts"), "utf8");
    const api = readFileSync(path.resolve(__dirname, "notificationCopy.ts"), "utf8");
    assert.equal(api, app, "copy packages/types/src/notificationCopy.ts over apps/api/src/utils/notificationCopy.ts");
});

test("the shared package exports the same builders", () => {
    for (const name of Object.keys(copy)) assert.equal(typeof (shared as Record<string, unknown>)[name], "function", name);
    assert.equal(shared.billNotice({ name: "Rent", amount: 499_50, sip: false, days: 2, lead: 3, on: "3 Jun" })!.body, "₹499.50 due on 3 Jun.");
});
