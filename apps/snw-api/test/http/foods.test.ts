import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { useTestApi } from "../harness";
import { TABLE_VERSION } from "../../src/scripts/buildFoods";
import { MESSAGES } from "../../src/utils/messages";

const api = useTestApi();
const ETAG = `"foods-v${TABLE_VERSION}"`;

describe("GET /foods", () => {
    it("sends the table with its ETag and a day's caching, and only the contract's fields", async () => {
        const r = await api.send("GET", "/foods");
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
            const r = await api.send("GET", "/foods", undefined, { "If-None-Match": sent });
            assert.equal(r.status, 304, sent);
            assert.equal(r.text, "");
            assert.equal(r.headers.get("etag"), ETAG);
        }
        const old = await api.send("GET", "/foods", undefined, { "If-None-Match": '"foods-v0"' });
        assert.equal(old.status, 200);
    });

    it("limits full downloads to 10 an hour, and never limits a 304", async () => {
        // The first two tests downloaded it twice.
        for (let i = 0; i < 8; i += 1) assert.equal((await api.send("GET", "/foods")).status, 200);
        const limited = await api.send("GET", "/foods");
        assert.deepEqual([limited.status, limited.json.code, limited.json.message], [429, "rate_limited", MESSAGES.rateLimited]);
        assert.ok(Number(limited.headers.get("retry-after")) > 0);
        const fresh = await api.send("GET", "/foods", undefined, { "If-None-Match": ETAG });
        assert.equal(fresh.status, 304);
    });
});
