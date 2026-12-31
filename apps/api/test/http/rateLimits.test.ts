import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { useTestApi, PASSWORD, type TestUser } from "../harness";
import { MESSAGES } from "../../src/utils/messages";
import { failed } from "./moneyChecks";

// The limiters in middleware/rateLimiter.ts (SNS-138): sign-in keyed by IP and email,
// change-password on its own counter, and the export, trip import and crash-report caps.

const api = useTestApi();
let me: TestUser;

before(async () => {
    await api.ready();
    me = await api.user("limits");
});

afterEach(() => api.resetLimits());

test("sign-in: 10 tries per IP and email, any case; another email from the same IP has its own count", async () => {
    for (let i = 0; i < 10; i++) {
        const email = i % 2 ? me.email.toUpperCase() : me.email;
        assert.equal((await api.send("POST", "/auth/login", { email, password: "wrong-pass-1" })).status, 401);
    }
    const limited = await api.send("POST", "/auth/login", { email: me.email, password: PASSWORD });
    failed(limited, 429, "rate_limited", { message: MESSAGES.rateLimitedAuth });
    assert.ok(Number(limited.headers.get("retry-after")) > 0);
    assert.ok(limited.json.requestId, "the 429 carries the request reference");
    assert.equal((await api.send("POST", "/auth/login", { email: "someone-else@example.test", password: "wrong-pass-1" })).status, 401);
});

test("sign-in and sign-up: 30 per IP per 15 minutes across emails, then 429 with requestId and Retry-After", async () => {
    for (let i = 0; i < 15; i++) {
        assert.equal((await api.send("POST", "/auth/login", { email: `spray-${i}@example.test`, password: "wrong-pass-1" })).status, 401, `login ${i + 1}`);
        const r = await api.send("POST", "/auth/register", { name: "Spray", email: `flood-${i}-${Date.now()}@example.test`, password: "flood-pass-1" });
        assert.equal(r.status, 201, `register ${i + 1}: ${r.text}`);
    }
    for (const [path, body] of [
        ["/auth/login", { email: "spray-31@example.test", password: "wrong-pass-1" }],
        ["/auth/register", { name: "Spray", email: `flood-31-${Date.now()}@example.test`, password: "flood-pass-1" }],
    ] as const) {
        const limited = await api.send("POST", path, body);
        failed(limited, 429, "rate_limited", { message: MESSAGES.rateLimitedAuth });
        assert.ok(Number(limited.headers.get("retry-after")) > 0);
        assert.ok(limited.json.requestId, "the 429 carries the request reference");
    }
});

test("change-password has its own count, per account: sign-in failures don't spend it, and the 11th wrong guess is 429", async () => {
    for (let i = 0; i < 10; i++) await api.send("POST", "/auth/login", { email: me.email, password: "wrong-pass-1" });
    for (let i = 0; i < 10; i++) {
        const r = await me.send("POST", "/auth/change-password", { currentPassword: "wrong-pass-1", newPassword: "another-pass-1" });
        assert.notEqual(r.status, 429, `guess ${i + 1}: ${r.text}`);
    }
    failed(await me.send("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "another-pass-1" }), 429, "rate_limited", { message: MESSAGES.rateLimitedAuth });
    failed(await api.send("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "another-pass-1" }), 401, "unauthenticated");
});

test("export: 10 per account per hour, then 429 with Retry-After", async () => {
    for (let i = 0; i < 10; i++) assert.equal((await me.send("GET", "/backup")).status, 200);
    const limited = await me.send("GET", "/backup");
    failed(limited, 429, "rate_limited", { message: MESSAGES.rateLimitedBackup });
    const wait = Number(limited.headers.get("retry-after"));
    assert.ok(wait > 3_500 && wait <= 3_600, String(wait));
    const other = await api.user("limits-other");
    assert.equal((await other.send("GET", "/backup")).status, 200, "per account");
});

test("trip import: preview and commit share 60 per account per 15 minutes", async () => {
    const t = await me.send("POST", "/trips", { name: "Limits", startDate: new Date(Date.now() - 86_400_000).toISOString(), endDate: new Date().toISOString(), members: [], budget: null });
    assert.equal(t.status, 201, t.text);
    const path = `/trips/${t.json.data._id}/import`;
    for (let i = 0; i < 60; i++) assert.notEqual((await me.send("POST", `${path}/${i % 2 ? "commit" : "preview"}`, { csv: "x" })).status, 429, `import ${i + 1}`);
    failed(await me.send("POST", `${path}/preview`, { csv: "x" }), 429, "rate_limited", { message: MESSAGES.rateLimitedImport });
});

test("crash reports: 30 per IP per hour without a token", async () => {
    for (let i = 0; i < 30; i++) assert.equal((await api.send("POST", "/diagnostics/client-errors", { message: `limit probe ${i}` })).status, 200);
    failed(await api.send("POST", "/diagnostics/client-errors", { message: "one too many" }), 429, "rate_limited", { message: MESSAGES.rateLimitedReports });
});
