import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Router } from "express";
import mongoose from "mongoose";
import { useTestApi } from "../harness";
import { snwConnection } from "../../src/config/db";
import { MESSAGES } from "../../src/utils/messages";
import { validate } from "../../src/middleware/validate";
import { z } from "../../src/schemas/z";
import v1 from "../../src/routes/v1";

// A throwaway route on the real v1 router, to check validate and the error shape end to end.
const probe = Router();
const probeSchema = { params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }), body: z.object({ grams: z.number().int().max(5000) }) };
probe.post("/:id", validate(probeSchema), (req, res) => { res.json({ ok: true, valid: req.valid }); });
v1.use("/__probe/meals", probe);

const api = useTestApi();

describe("skeleton", () => {
    it("answers /snw/health with the database state", async () => {
        const r = await api.send("GET", "/health");
        assert.equal(r.status, 200);
        assert.deepEqual(r.json, { ok: true, db: "connected" });
        assert.match(r.headers.get("x-request-id") ?? "", /^[2-9A-Z]{6}$/);
    });

    it("answers an unknown route in the error shape, with the request id", async () => {
        const r = await api.send("GET", "/nothing-here", undefined, { "X-Request-Id": "ABC234" });
        assert.equal(r.status, 404);
        assert.deepEqual(r.json, { success: false, statusCode: 404, code: "route_not_found", message: MESSAGES.routeNotFound, data: null, requestId: "ABC234" });
        const outside = await api.send("GET", "/snw-not/x");
        assert.equal(outside.status, 404);
    });

    it("refuses a body that isn't JSON, and broken JSON", async () => {
        const text = await fetch(`${api.base}/snw/api/v1/__probe/meals/6a76aa11bb22cc33dd44c688`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "grams=5" });
        assert.equal(text.status, 400);
        assert.equal(((await text.json()) as { code: string }).code, "invalid_json");
        const broken = await fetch(`${api.base}/snw/api/v1/__probe/meals/6a76aa11bb22cc33dd44c688`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
        assert.equal(((await broken.json()) as { code: string }).code, "invalid_json");
    });

    it("validates: a bad id is 404, a bad body is 400 with labelled issues, an extra field is refused", async () => {
        const id = await api.send("POST", "/__probe/meals/not-an-id", { grams: 1 });
        assert.deepEqual([id.status, id.json.code, id.json.message], [404, "not_found", "That meal doesn't exist any more"]);
        const big = await api.send("POST", "/__probe/meals/6a76aa11bb22cc33dd44c688", { grams: 9000 });
        assert.deepEqual([big.status, big.json.code, big.json.message, big.json.issues], [400, "invalid_input", "Grams is too big", [{ path: "grams", message: "Grams is too big" }]]);
        const missing = await api.send("POST", "/__probe/meals/6a76aa11bb22cc33dd44c688", {});
        assert.equal(missing.json.message, "Grams is required");
        const extra = await api.send("POST", "/__probe/meals/6a76aa11bb22cc33dd44c688", { grams: 1, userId: "x" });
        assert.deepEqual([extra.status, extra.json.message], [400, MESSAGES.unexpectedField]);
        const fine = await api.send("POST", "/__probe/meals/6a76aa11bb22cc33dd44c688", { grams: 120 });
        assert.deepEqual(fine.json.valid.body, { grams: 120 });
    });

    it("leaves zod's global error map alone, so a hosted Save n Spend keeps its own messages", async () => {
        const r = z.object({ grams: z.number() }).safeParse({});
        assert.equal(r.success, false);
        assert.notEqual(r.error?.issues[0].message, "Grams is required");
    });

    it("binds every model to its own connection and the right database, never mongoose's default", () => {
        assert.deepEqual(mongoose.modelNames(), []);
        assert.ok(snwConnection.modelNames().length > 0);
        for (const name of snwConnection.modelNames()) {
            assert.equal(snwConnection.model(name).db, snwConnection, name);
            assert.match(snwConnection.model(name).db.name, /^snack-n-sweat-/, name);
        }
        assert.equal(snwConnection.db?.databaseName, api.dbName);
    });

    it("answers 503 paused while the database is closed", async () => {
        await snwConnection.close();
        try {
            const r = await api.send("GET", "/anything");
            assert.deepEqual([r.status, r.json.code, r.json.message, r.headers.get("retry-after")], [503, "paused", MESSAGES.paused, "5"]);
            const health = await api.send("GET", "/health");
            assert.deepEqual(health.json, { ok: true, db: "connecting" });
        }
        finally {
            await snwConnection.openUri(process.env.SNW_MONGO_URI!, { dbName: api.dbName });
        }
    });
});
