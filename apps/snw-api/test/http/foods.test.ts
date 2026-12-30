import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "crypto";
import http from "http";
import zlib from "zlib";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { client, type TestUser, useTestApi } from "../harness";
import { foodTable } from "../../src/data/foodTable";
import { TABLE_VERSION } from "../../src/scripts/buildFoods";
import { CONSENT_MESSAGE } from "../../src/middleware/requireConsent";
import { MESSAGES } from "../../src/utils/messages";

const api = useTestApi();
let ETAG = "";
before(async () => { ETAG = (await foodTable()).etag; });
const secret = () => process.env.SNW_JWT_SECRET!;

describe("GET /foods", () => {
    let u: TestUser;
    before(async () => { await api.ready(); u = await api.user("foods"); });

    it("sends the table with its ETag and a day's caching, and only the contract's fields", async () => {
        const r = await u.send("GET", "/foods");
        assert.equal(r.status, 200);
        assert.equal(r.headers.get("etag"), ETAG);
        assert.equal(r.headers.get("cache-control"), "private, max-age=86400");
        assert.match(r.headers.get("content-type") ?? "", /^application\/json/);
        assert.deepEqual([r.json.success, r.json.statusCode], [true, 200]);
        assert.deepEqual(Object.keys(r.json.data).sort(), ["aliases", "foods", "nutrients", "portions", "version"]);
        assert.equal(r.json.data.nutrients.length, r.json.data.foods[0].n.length);
        assert.equal(r.json.data.version, TABLE_VERSION);
        assert.ok(r.json.data.foods.length > 5000);
        assert.deepEqual(r.json.data.aliases.chai, ["recipe:masala-chai"]);
        assert.equal(r.json.data.portions.katori, 150);
        const poha = r.json.data.foods.find((f: { id: string }) => f.id === "recipe:poha");
        assert.equal(poha.source, "recipe");
        assert.ok(poha.recipe.ingredients.length > 0);
    });

    it("answers 304 with no body when the app already has this table", async () => {
        for (const sent of [ETAG, `W/${ETAG}`, `"other", ${ETAG}`, "*"]) {
            const r = await u.send("GET", "/foods", undefined, { "If-None-Match": sent });
            assert.equal(r.status, 304, sent);
            assert.equal(r.text, "");
            assert.equal(r.headers.get("etag"), ETAG);
        }
        const old = await u.send("GET", "/foods", undefined, { "If-None-Match": '"foods-v0"' });
        assert.equal(old.status, 200);
    });

    it("limits full downloads to 10 an hour per user, and never limits a 304", async () => {
        // The first two tests downloaded it twice as this user.
        for (let i = 0; i < 8; i += 1) assert.equal((await u.send("GET", "/foods")).status, 200);
        const limited = await u.send("GET", "/foods");
        assert.deepEqual([limited.status, limited.json.code, limited.json.message], [429, "rate_limited", MESSAGES.rateLimited]);
        assert.ok(Number(limited.headers.get("retry-after")) > 0);
        const fresh = await u.send("GET", "/foods", undefined, { "If-None-Match": ETAG });
        assert.equal(fresh.status, 304);
        const other = await api.user("foods-other");
        assert.equal((await other.send("GET", "/foods")).status, 200);
    });
});

/** A raw GET, so the reply's bytes are read as sent (fetch would unzip them). */
const raw = (url: string, headers: Record<string, string>): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> =>
    new Promise((resolve, reject) => {
        http.get(url, { headers }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
        }).on("error", reject);
    });

describe("GET /foods gzip", () => {
    it("sends gzip that decodes to the same table when the phone accepts it, plain JSON when not, and 304 only on this content's ETag", async () => {
        const u = await api.user("foods-gzip");
        const url = `${api.base}/snw/api/v1/foods`;
        const auth = { Authorization: `Bearer ${u.accessToken}` };
        const zipped = await raw(url, { ...auth, "Accept-Encoding": "gzip, deflate, br" });
        assert.equal(zipped.status, 200);
        assert.equal(zipped.headers["content-encoding"], "gzip");
        assert.match(String(zipped.headers.vary), /Accept-Encoding/);
        const plain = await raw(url, { ...auth, "Accept-Encoding": "identity" });
        assert.equal(plain.status, 200);
        assert.equal(plain.headers["content-encoding"], undefined);
        assert.ok(zipped.body.length * 4 < plain.body.length, `${zipped.body.length} B gzipped of ${plain.body.length} B`);
        assert.equal(zlib.gunzipSync(zipped.body).toString("utf8"), plain.body.toString("utf8"));
        assert.equal(JSON.parse(plain.body.toString("utf8")).data.version, 2);
        const etag = `"foods-v2-${createHash("sha256").update(plain.body).digest("hex").slice(0, 16)}"`;
        assert.deepEqual([zipped.headers.etag, plain.headers.etag], [etag, etag], "the ETag is a hash of the table as served");
        const fresh = await raw(url, { ...auth, "Accept-Encoding": "gzip", "If-None-Match": etag });
        assert.deepEqual([fresh.status, fresh.body.length, fresh.headers.etag], [304, 0, etag]);
        for (const held of ['"foods-v1"', '"foods-v2"', '"foods-v2-0000000000000000"']) {
            const r = await raw(url, { ...auth, "Accept-Encoding": "gzip", "If-None-Match": held });
            assert.equal(r.status, 200, `a phone holding ${held} gets this table`);
        }
    });
});

describe("GET /foods sign-in", () => {
    it("refuses a request with no token, with or without If-None-Match, and names no table version", async () => {
        for (const headers of [{}, { "If-None-Match": ETAG }, { "If-None-Match": "*" }] as Record<string, string>[]) {
            const r = await api.send("GET", "/foods", undefined, headers);
            assert.deepEqual([r.status, r.json.code], [401, "unauthenticated"], JSON.stringify(headers));
            assert.doesNotMatch(`${r.headers.get("etag")} ${r.text}`, /foods-v/);
        }
    });

    it("refuses an expired, Save n Spend-style or wrong-audience token, with or without If-None-Match", async () => {
        const u = await api.user("foods-tokens");
        const loginTime = new Date().toISOString();
        const tokens: Record<string, string> = {
            expired: jwt.sign({ loginTime, exp: Math.floor(Date.now() / 1000) - 10 }, secret(), { subject: u.id, audience: "snack-n-sweat" }),
            saveNSpend: jwt.sign({ userId: u.id, name: "Test Runner", email: u.email, loginTime }, `save-n-spend-${randomBytes(24).toString("hex")}`, { expiresIn: "7d" }),
            saveNSpendShapeOurSecret: jwt.sign({ userId: u.id, name: "Test Runner", email: u.email, loginTime }, secret(), { expiresIn: "7d" }),
            wrongAudience: jwt.sign({ loginTime }, secret(), { subject: u.id, audience: "save-n-spend", expiresIn: 3600 }),
            refreshAsAccess: u.refreshToken,
        };
        for (const [name, token] of Object.entries(tokens)) {
            for (const headers of [{}, { "If-None-Match": ETAG }] as Record<string, string>[]) {
                const r = await client(api.base, () => token)("GET", "/foods", undefined, headers);
                assert.deepEqual([r.status, r.json.code], [401, "unauthenticated"], `${name} ${JSON.stringify(headers)}`);
                assert.doesNotMatch(`${r.headers.get("etag")} ${r.text}`, /foods-v/, name);
            }
        }
        assert.equal((await u.send("GET", "/foods", undefined, { "If-None-Match": ETAG })).status, 304);
    });

    it("holds the table behind a newer notice, like every data route", async () => {
        const u = await api.user("foods-notice");
        // No route can lower a notice version; set it as an older sign-up would have it.
        await api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        for (const headers of [{}, { "If-None-Match": ETAG }] as Record<string, string>[]) {
            const r = await u.send("GET", "/foods", undefined, headers);
            assert.deepEqual([r.status, r.json.code, r.json.message], [403, "consent_update_required", CONSENT_MESSAGE], JSON.stringify(headers));
        }
    });
});
