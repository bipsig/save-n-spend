import { before, test } from "node:test";
import assert from "node:assert/strict";
import { request } from "http";
import { useTestApi, type TestUser } from "../harness";

// Body size limits (SNS-279): 1 MB on every route but a restore and a trip import, whose bodies
// are read only after the sign-in (and, for a restore, its hourly limiter).

const api = useTestApi();
const MB = 1024 * 1024;
let me: TestUser;

const url = (path: string) => `${api.base}/api/v1${path}`;
const post = (path: string, body: string, headers: Record<string, string> = {}) =>
    fetch(url(path), { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body });
const codeOf = async (r: Response) => [r.status, ((await r.json()) as { code: string }).code];

before(async () => {
    await api.ready();
    me = await api.user("body-limits");
});

test("a stranger's restore is refused unread on every spelling of the path, and without waiting for a promised body", async () => {
    // Not JSON at all: if the body were parsed before the sign-in, this would be 400 invalid_json.
    const junk = "{".repeat(2 * MB);
    for (const path of ["/backup/restore", "/backup/restore/", "/BACKUP/Restore"]) {
        assert.deepEqual([path, ...(await codeOf(await post(path, junk)))], [path, 401, "unauthenticated"]);
    }
    assert.deepEqual(await codeOf(await post("/backup/restore", "y".repeat(26 * MB), { Authorization: "Bearer nope" })), [401, "unauthenticated"]);

    const answer = await new Promise<number>((resolve, reject) => {
        const req = request(url("/backup/restore"), { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": String(20 * MB) } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); req.destroy(); });
        req.on("error", (e) => (e.message.includes("socket hang up") ? undefined : reject(e)));
        req.write("{\"version\":");
        setTimeout(() => reject(new Error("the server waited for the body")), 3000).unref();
    });
    assert.equal(answer, 401);
    api.resetLimits();
});

test("any other route reads at most 1 MB, before the sign-in too", async () => {
    const big = JSON.stringify({ email: "a@example.test", password: "x".repeat(MB + 10) });
    assert.deepEqual(await codeOf(await post("/auth/login", big)), [413, "body_too_large"]);
    assert.deepEqual(await codeOf(await post("/accounts", big, { Authorization: `Bearer ${me.token}` })), [413, "body_too_large"]);
    api.resetLimits();
});

test("a signed-in restore is read at more than 1 MB; broken JSON there is still invalid_json", async () => {
    await me.account("Body bank");
    const backup = (await me.send("GET", "/backup")).json.data;
    // An unknown field on a loose document: the schema keeps it, Mongoose drops it on insert.
    backup.accounts[0].padding = "x".repeat(1.5 * MB);
    const r = await me.send("POST", "/backup/restore/", { ...backup, confirm: true });
    assert.equal(r.status, 200, r.text.slice(0, 200));
    assert.deepEqual(await codeOf(await post("/backup/restore", "{", { Authorization: `Bearer ${me.token}` })), [400, "invalid_json"]);
    api.resetLimits();
});

test("a trip import is read at more than 1 MB once signed in, and refused unread before", async () => {
    const t = await me.send("POST", "/trips", { name: "Big file", startDate: new Date(Date.now() - 86_400_000).toISOString(), endDate: new Date().toISOString(), members: [], budget: null });
    assert.equal(t.status, 201, t.text);
    const csv = ["Date,Description,Category,Cost,Currency,Test Runner", "", ..."x".repeat(15_000).split("").map(() => `2026-12-01,${"Cab ".repeat(20)},Taxi,1.00,INR,0.00`)].join("\n");
    assert.ok(csv.length > 1.2 * MB && csv.length < 2_000_000);
    const signed = await me.send("POST", `/trips/${t.json.data._id}/import/preview`, { csv });
    assert.notEqual(signed.json?.code, "body_too_large", signed.text.slice(0, 200));
    assert.notEqual(signed.status, 413);
    assert.deepEqual(await codeOf(await post(`/trips/${t.json.data._id}/import/preview`, "{".repeat(2 * MB))), [401, "unauthenticated"]);
});
