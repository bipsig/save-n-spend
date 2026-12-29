import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { useTestApi } from "../harness";
import { MESSAGES } from "../../src/utils/messages";

const api = useTestApi();

const crash = { message: 'Cannot read properties of undefined (reading "·")', stack: "at Food (index.bundle:1:2)", screen: "/whats-new/[version]", requestId: "7K2QXB", appVersion: "0.1.1" };

// The log is written after the reply goes out, so a test waits for its row.
const rowFor = async (filter: Record<string, unknown>) => {
    for (let i = 0; i < 50; i++) {
        const row = await api.db().collection("snw_requestlogs").findOne(filter);
        if (row) return row;
        await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`no log row for ${JSON.stringify(filter)}`);
};

describe("POST /diagnostics/client-errors", () => {
    it("takes a report with no token and keeps only the listed fields, as an app row", async () => {
        api.resetLimits();
        const r = await api.send("POST", "/diagnostics/client-errors", crash);
        assert.deepEqual([r.status, r.json.data], [200, { requestId: "7K2QXB" }]);
        const row = await rowFor({ source: "app", requestId: "7K2QXB" });
        const { _id, createdAt, ...rest } = row;
        assert.ok(_id && createdAt instanceof Date);
        assert.deepEqual(rest, {
            source: "app", requestId: "7K2QXB", userId: null, route: "/whats-new/[version]", status: null, durationMs: null,
            message: crash.message, stack: crash.stack, appVersion: "0.1.1",
        });
    });

    it("takes quoted text out of the message and the stack before the log line and the row", async () => {
        api.resetLimits();
        const raw = 'B1 tab throw near "paneer tikka" on purpose';
        const lines: string[] = [];
        const original = console.error;
        console.error = (line: string) => lines.push(line);
        try {
            const r = await api.send("POST", "/diagnostics/client-errors", {
                ...crash, requestId: "P4NR2T", message: raw, stack: `Error: ${raw}\n    at Progress (index.bundle:1:2)`,
            });
            assert.equal(r.status, 200);
        }
        finally {
            console.error = original;
        }
        const row = await rowFor({ source: "app", requestId: "P4NR2T" });
        assert.equal(row.message, 'B1 tab throw near "·" on purpose');
        assert.equal(row.stack, 'Error: B1 tab throw near "·" on purpose\n    at Progress (index.bundle:1:2)');
        const line = lines.find((l) => l.includes("P4NR2T"));
        assert.ok(line && !line.includes("paneer"));
    });

    it("names the account when the report carries its token", async () => {
        api.resetLimits();
        const u = await api.user("crash");
        assert.equal((await u.send("POST", "/diagnostics/client-errors", { ...crash, requestId: "Q2W9TA" })).status, 200);
        const row = await rowFor({ source: "app", requestId: "Q2W9TA" });
        assert.equal(String(row.userId), u.id);
    });

    it("refuses a screen that is a path with values, a bad reference and an unknown field", async () => {
        api.resetLimits();
        for (const body of [
            { ...crash, screen: "/dish-picker?q=paneer tikka" },
            { ...crash, screen: "/food entry" },
            { ...crash, requestId: "abc" },
            { ...crash, email: "a@example.test" },
            { ...crash, message: "" },
        ]) {
            const r = await api.send("POST", "/diagnostics/client-errors", body);
            assert.equal(r.status, 400, JSON.stringify(body));
        }
    });

    it("answers the 31st report in an hour from one phone with 429", async () => {
        api.resetLimits();
        for (let i = 0; i < 30; i++) {
            assert.equal((await api.send("POST", "/diagnostics/client-errors", { message: "loop" })).status, 200);
        }
        const r = await api.send("POST", "/diagnostics/client-errors", { message: "loop" });
        assert.deepEqual([r.status, r.json.code, r.json.message], [429, "rate_limited", MESSAGES.rateLimitedReports]);
        api.resetLimits();
    });
});

describe("GET /diagnostics/requests", () => {
    it("needs a token", async () => {
        assert.equal((await api.send("GET", "/diagnostics/requests")).status, 401);
    });

    it("lists only the caller's own rows, newest first, without the stack or the user", async () => {
        api.resetLimits();
        const me = await api.user("diag-me");
        const other = await api.user("diag-other");
        await me.send("PUT", "/weights/2026-12-20", { weightG: 72_000 });
        await me.send("POST", "/diagnostics/client-errors", { ...crash, requestId: "3MHT7P" });
        await other.send("POST", "/diagnostics/client-errors", { ...crash, requestId: "9QW4ZC" });
        await rowFor({ requestId: "3MHT7P", source: "app" });
        await rowFor({ requestId: "9QW4ZC", source: "app" });
        await rowFor({ userId: new Types.ObjectId(me.id), route: "PUT /snw/api/v1/weights/:day" });

        const r = await me.send("GET", "/diagnostics/requests");
        assert.equal(r.status, 200);
        const rows = r.json.data as { requestId: string; source: string; route: string; createdAt: string }[];
        assert.ok(rows.some((x) => x.requestId === "3MHT7P" && x.source === "app"));
        assert.ok(!rows.some((x) => x.requestId === "9QW4ZC"));
        assert.ok(rows.some((x) => x.route === "PUT /snw/api/v1/weights/:day" && x.source === "api"), "the day key is not in the log");
        assert.ok(!rows.some((x) => /\d{4}-\d{2}-\d{2}/.test(x.route)));
        for (const row of rows) assert.deepEqual(Object.keys(row).filter((k) => ["stack", "userId", "_id"].includes(k)), []);
        const times = rows.map((x) => Date.parse(x.createdAt));
        assert.deepEqual(times, [...times].sort((a, b) => b - a));
    });

    it("stays open while a newer notice waits", async () => {
        api.resetLimits();
        const u = await api.user("diag-notice");
        await api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        assert.equal((await u.send("GET", "/diagnostics/requests")).status, 200);
        assert.equal((await u.send("POST", "/diagnostics/client-errors", { message: "x" })).status, 200);
    });

    it("reads a row written before rows had a source as an api row", async () => {
        api.resetLimits();
        const u = await api.user("diag-old");
        // No route writes a row without `source` any more; this is the shape already in the collection.
        await api.db().collection("snw_requestlogs").insertOne({ requestId: "OLD234", userId: new Types.ObjectId(u.id), route: "GET /snw/api/v1/day", status: 200, durationMs: 5, message: null, stack: null, appVersion: null, createdAt: new Date() });
        const r = await u.send("GET", "/diagnostics/requests");
        const old = (r.json.data as { requestId: string; source: string }[]).find((x) => x.requestId === "OLD234");
        assert.equal(old?.source, "api");
    });
});
