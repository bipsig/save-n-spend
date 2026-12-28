import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { client, type TestUser, useTestApi } from "../harness";
import { TABLE_VERSION } from "../../src/scripts/buildFoods";
import { CONSENT_MESSAGE } from "../../src/middleware/requireConsent";
import { MESSAGES } from "../../src/utils/messages";

const api = useTestApi();
const ETAG = `"foods-v${TABLE_VERSION}"`;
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
        assert.deepEqual(Object.keys(r.json.data).sort(), ["aliases", "foods", "portions", "version"]);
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
