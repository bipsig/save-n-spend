import { before, test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { gunzipSync } from "node:zlib";
import { useTestApi, type TestUser } from "../harness";

// Gzip on the two big replies (SNS-288): GET /backup and GET /investments/report, only when the
// client asks for it.

const api = useTestApi();
let me: TestUser;

/** The raw reply: fetch would unzip it and hide what was sent. */
const raw = (path: string, acceptEncoding?: string) => new Promise<{ status: number; encoding?: string; vary?: string; body: Buffer }>((resolve, reject) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${me.token}`, ...(acceptEncoding ? { "Accept-Encoding": acceptEncoding } : {}) };
    request(`${api.base}/api/v1${path}`, { headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, encoding: res.headers["content-encoding"], vary: String(res.headers.vary ?? ""), body: Buffer.concat(chunks) }));
    }).on("error", reject).end();
});

before(async () => {
    await api.ready();
    me = await api.user("gzip");
    const bank = await me.account("Gzip bank");
    await me.account("Gzip fund", { type: "investment" });
    const cat = await me.category();
    for (let i = 0; i < 30; i++) {
        const r = await me.send("POST", "/transactions", { type: "expense", amount: 1_000 + i, account: bank, category: cat, title: `Lunch number ${i}`, occurredAt: new Date(Date.now() - i * 3_600_000).toISOString() });
        assert.equal(r.status, 201, r.text);
    }
    api.resetLimits();
});

test("backup and the investments report are gzipped when asked; the unzipped reply is the plain one", async () => {
    for (const path of ["/backup", "/investments/report"]) {
        const zipped = await raw(path, "gzip, deflate, br");
        assert.deepEqual([path, zipped.status, zipped.encoding], [path, 200, "gzip"]);
        assert.match(zipped.vary!, /accept-encoding/i);
        const plain = await raw(path);
        assert.deepEqual([path, plain.encoding], [path, undefined]);
        assert.ok(zipped.body.length < plain.body.length, `${path}: ${zipped.body.length} vs ${plain.body.length}`);
        const a = JSON.parse(gunzipSync(zipped.body).toString());
        const b = JSON.parse(plain.body.toString());
        for (const k of ["exportedAt", "asOf"]) { delete a.data[k]; delete b.data[k]; }
        assert.deepEqual(a, b);
    }
    api.resetLimits();
});

test("no gzip when the client refuses it, or on any other route", async () => {
    assert.equal((await raw("/backup", "gzip;q=0, identity")).encoding, undefined);
    assert.equal((await raw("/backup", "br")).encoding, undefined);
    const other = await raw("/transactions", "gzip");
    assert.deepEqual([other.status, other.encoding], [200, undefined]);
    api.resetLimits();
});
