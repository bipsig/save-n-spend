import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { MESSAGES, styleProblems } from "../../src/utils/messages";

const api = useTestApi();

const bug = { kind: "bug", title: "Water count went back", body: "I tapped water twice, closed the app and it showed one less.", screen: "today" };
const oid = (id: string) => new Types.ObjectId(id);

// The request log is written after the reply goes out, so a test waits for its rows.
const logRows = async (userId: string, atLeast: number) => {
    for (let i = 0; i < 50; i++) {
        const rows = await api.db().collection("snw_requestlogs").find({ userId: oid(userId) }).toArray();
        if (rows.length >= atLeast) return rows;
        await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("no log rows");
};

const send = (u: TestUser, body: unknown, key?: string) => u.send("POST", "/feedback", body, key ? { "Idempotency-Key": key } : {});

describe("POST /feedback", () => {
    it("keeps the report with only what was sent, and answers its Ref, never the user id or ticket", async () => {
        const u = await api.user("fb-create");
        const context = { appVersion: "0.2.0", build: "5", os: "iOS 26.5", model: "iPhone 17", timeZone: "Asia/Kolkata", fromScreen: "/today", recentRefs: ["9QW4ZC"], privacyMode: true };
        const r = await send(u, { ...bug, context, crashRef: "7K2QXB" });
        assert.equal(r.status, 201, r.text);
        const d = r.json.data;
        assert.match(d.ref, /^[2-9A-HJKMNP-Z]{6}$/);
        assert.deepEqual({ ...d, _id: typeof d._id, ref: typeof d.ref, createdAt: typeof d.createdAt }, {
            _id: "string", ref: "string", kind: "bug", title: bug.title, body: bug.body, screen: "today", context,
            followsUp: null, crashRef: "7K2QXB", status: "received", fixedIn: null, reply: null, repliedAt: null, statusChangedAt: null, createdAt: "string",
        });
        const row = await api.db().collection("snw_feedback").findOne({ ref: d.ref });
        assert.equal(String(row?.userId), u.id);
    });

    it("refuses a short bug, a bad kind or screen, an unknown context field and a text field it doesn't take", async () => {
        const u = await api.user("fb-valid");
        const cases: [unknown, string][] = [
            [{ ...bug, body: "broken" }, "Description needs at least 10 characters"],
            [{ ...bug, title: "ok" }, "Title needs at least 3 characters"],
            [{ ...bug, title: "\u200b\u200b\u200bab" }, "Title needs at least 3 characters"],
            [{ ...bug, kind: "rant" }, MESSAGES.feedbackBadKind],
            [{ ...bug, screen: "home" }, MESSAGES.feedbackBadScreen],
            [{ ...bug, context: { dish: "paneer" } }, MESSAGES.unexpectedField],
            [{ ...bug, context: { fromScreen: "/dish-picker?q=paneer" } }, "That screen name isn't valid"],
            [{ ...bug, context: { recentRefs: ["A", "B", "C", "D"] } }, "That reference isn't valid"],
            [{ ...bug, crashRef: "nope" }, MESSAGES.feedbackBadCrashRef],
            [{ ...bug, body: "x".repeat(2001) }, "Description can be at most 2,000 characters"],
            [{ ...bug, userId: u.id }, MESSAGES.unexpectedField],
        ];
        for (const [body, message] of cases) {
            const r = await send(u, body);
            assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
            assert.equal(r.json.message, message);
            assert.deepEqual(styleProblems(r.json.message), []);
        }
        // An idea or "other" may be the title alone.
        assert.equal((await send(u, { kind: "idea", title: "Show protein" })).status, 201);
    });

    it("allows 5 sent reports a day; a replay of a sent one answers 201 without using the allowance", async () => {
        const u = await api.user("fb-limit");
        const first = await send(u, bug, "fb-limit-key-1");
        assert.equal(first.status, 201);
        for (let i = 2; i <= 5; i++) assert.equal((await send(u, { ...bug, title: `Report number ${i}` })).status, 201);
        const replay = await send(u, bug, "fb-limit-key-1");
        assert.deepEqual([replay.status, replay.json.data.ref, replay.headers.get("idempotent-replayed")], [201, first.json.data.ref, "true"]);
        // A refused form doesn't count either, so the 6th sent one is what hits the limit.
        assert.equal((await send(u, { ...bug, body: "short" })).status, 400);
        const sixth = await send(u, { ...bug, title: "Report number 6" });
        assert.deepEqual([sixth.status, sixth.json.code, sixth.json.message], [429, "rate_limited", MESSAGES.rateLimitedFeedback]);
        assert.ok(Number(sixth.headers.get("retry-after")) > 0);
        assert.equal(await api.db().collection("snw_feedback").countDocuments({ userId: oid(u.id) }), 5);
        // Another account has its own allowance.
        assert.equal((await send(await api.user("fb-limit-other"), bug)).status, 201);
    });

    it("refuses the 51st waiting report, and counts only Received and Looking at it", async () => {
        const u = await api.user("fb-cap");
        // Fifty waiting reports straight into the database: the route's 5 a day can't make them.
        const docs = Array.from({ length: 50 }, (_, i) => ({ userId: oid(u.id), ref: `CAP${String(i).padStart(3, "0")}`, kind: "idea", title: "x", body: "", status: i % 2 ? "received" : "looking", createdAt: new Date() }));
        await api.db().collection("snw_feedback").insertMany(docs);
        const r = await send(u, bug);
        assert.deepEqual([r.status, r.json.code, r.json.message], [409, "limit_reached", MESSAGES.feedbackOpenCap]);
        await api.db().collection("snw_feedback").updateOne({ ref: "CAP000" }, { $set: { status: "fixed", fixedIn: "0.2.1" } });
        assert.equal((await send(u, bug)).status, 201);
    });

    it("a blocked account gets 403 on send, with nothing stored, and can still read its reports", async () => {
        const u = await api.user("fb-blocked");
        assert.equal((await send(u, { kind: "idea", title: "Before the block" })).status, 201);
        process.env.SNW_FEEDBACK_BLOCKED_USER_IDS = ` ${new Types.ObjectId()}, ${u.id} `;
        try {
            const r = await send(u, bug, "fb-blocked-key");
            assert.deepEqual([r.status, r.json.code, r.json.message], [403, "forbidden", MESSAGES.feedbackBlocked]);
            assert.equal(await api.db().collection("snw_feedback").countDocuments({ userId: oid(u.id) }), 1);
            assert.equal(await api.db().collection("snw_idempotencyrecords").countDocuments({ key: "fb-blocked-key" }), 0, "no key claimed");
            const list = await u.send("GET", "/feedback");
            assert.deepEqual([list.status, list.json.data.total], [200, 1]);
            // Someone not on the list sends as usual.
            assert.equal((await send(await api.user("fb-unblocked"), bug)).status, 201);
        }
        finally {
            delete process.env.SNW_FEEDBACK_BLOCKED_USER_IDS;
        }
        for (const value of ["", ",", " , "]) {
            process.env.SNW_FEEDBACK_BLOCKED_USER_IDS = value;
            assert.equal((await send(u, { ...bug, title: `Empty list ${JSON.stringify(value)}` })).status, 201, "an empty list blocks nobody");
        }
        delete process.env.SNW_FEEDBACK_BLOCKED_USER_IDS;
    });

    it("waits behind a newer notice (ruling Q7), as other data routes do", async () => {
        const u = await api.user("fb-consent");
        // An account that agreed to an older notice: no route can make one.
        await api.db().collection("snw_users").updateOne({ _id: oid(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        for (const [method, path, body] of [["POST", "/feedback", bug], ["GET", "/feedback", undefined]] as const) {
            const r = await u.send(method, path, body);
            assert.deepEqual([r.status, r.json.code], [403, "consent_update_required"]);
        }
    });

    it("links a follow-up only to one of the sender's own reports", async () => {
        const a = await api.user("fb-follow-a");
        const b = await api.user("fb-follow-b");
        const mine = (await send(a, bug)).json.data;
        const theirs = (await send(b, bug)).json.data;
        const ok = await send(a, { ...bug, title: `Re: ${bug.title}`, followsUp: mine._id });
        assert.deepEqual([ok.status, ok.json.data.followsUp], [201, mine._id]);
        const other = await send(a, { ...bug, followsUp: theirs._id });
        assert.deepEqual([other.status, other.json.code], [400, "invalid_reference"]);
    });

    it("never writes the report's words to the request log", async () => {
        const u = await api.user("fb-log");
        const secret = "Paneer tikka masala went missing";
        assert.equal((await send(u, { kind: "bug", title: secret, body: `${secret} after I saved it twice` })).status, 201);
        const rows = await logRows(u.id, 1);
        assert.ok(rows.some((r) => r.route === "POST /snw/api/v1/feedback" && r.status === 201));
        assert.doesNotMatch(JSON.stringify(rows), /Paneer|tikka/);
    });
});

describe("GET /feedback", () => {
    it("lists only the caller's reports, newest first, and a single one 404s for anyone else", async () => {
        const a = await api.user("fb-list-a");
        const b = await api.user("fb-list-b");
        const first = (await send(a, { kind: "idea", title: "First idea" })).json.data;
        await send(a, { kind: "other", title: "Second one" });
        await send(b, { kind: "idea", title: "Not yours" });
        const list = await a.send("GET", "/feedback");
        assert.equal(list.status, 200);
        assert.deepEqual(list.json.data.items.map((r: { title: string }) => r.title), ["Second one", "First idea"]);
        assert.deepEqual([list.json.data.total, list.json.data.hasNextPage], [2, false]);
        assert.ok(!("userId" in list.json.data.items[0]) && !("ticket" in list.json.data.items[0]));
        assert.equal((await a.send("GET", `/feedback/${first._id}`)).json.data.title, "First idea");
        const notYours = await b.send("GET", `/feedback/${first._id}`);
        assert.deepEqual([notYours.status, notYours.json.code, notYours.json.message], [404, "not_found", "That report doesn't exist any more"]);
        assert.equal((await a.send("GET", "/feedback/not-an-id")).status, 404);
        assert.equal((await api.send("GET", "/feedback")).status, 401);
    });
});

describe("GET /me canTriage", () => {
    it("says whether the account is on SNW_TRIAGE_USER_IDS, on GET /me and at sign-in", async () => {
        const u = await api.user("fb-me");
        assert.equal((await u.send("GET", "/me")).json.data.canTriage, false);
        process.env.SNW_TRIAGE_USER_IDS = u.id;
        try {
            assert.equal((await u.send("GET", "/me")).json.data.canTriage, true);
            api.resetLimits();
            const login = await api.send("POST", "/auth/login", { email: u.email, password: u.password });
            assert.equal(login.json.data.canTriage, true);
        }
        finally {
            delete process.env.SNW_TRIAGE_USER_IDS;
        }
    });
});
