import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "crypto";
import { ObjectId } from "mongodb";
import { useTestApi, type TestUser } from "../harness";
import { MESSAGES, styleProblems } from "../../src/utils/messages";
import { MISSING, failed, keyed, replayed } from "./moneyChecks";

// Report a problem (SNS-250): POST /feedback, GET /feedback, GET /feedback/:id, the per-user
// daily limit, the open cap, and the FEEDBACK_BLOCKED_USER_IDS block list.

const api = useTestApi();
const BLOCKED = "FEEDBACK_BLOCKED_USER_IDS";

const bug = (title = "Budget bar is stuck", extra: Record<string, unknown> = {}) =>
    ({ kind: "bug", title, body: "I added a spend and the bar did not move.", ...extra });

const reportsOf = (u: TestUser) => api.ro.col("feedbacks").find<Record<string, unknown>>({ userId: new ObjectId(u.id) });

let me: TestUser;
let other: TestUser;

before(async () => {
    await api.ready();
    me = await api.user("feedback");
    other = await api.user("feedback-other");
});

afterEach(() => {
    delete process.env[BLOCKED];
    api.resetLimits();
});

test("create: 201 with a six-character ref, received, text trimmed and control characters dropped; no userId or ticket", async () => {
    const r = await me.send("POST", "/feedback", {
        kind: "bug",
        title: "  Cash flow\u0007 total is off  ",
        body: "Line one\r\nLine two\u0000",
        screen: "cashFlow",
        context: { appVersion: "2.9.0", build: "28", os: "iOS 26.5", model: "iPhone 17 Pro", timeZone: "Asia/Kolkata", fromScreen: "/cash-flow", recentRefs: ["7K2QXB"], privacyMode: true },
    });
    assert.equal(r.status, 201, r.text);
    const d = r.json.data;
    assert.match(d.ref, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    assert.equal(d.status, "received");
    assert.equal(d.title, "Cash flow total is off");
    assert.equal(d.body, "Line one\nLine two");
    assert.equal(d.screen, "cashFlow");
    assert.deepEqual(d.context, { appVersion: "2.9.0", build: "28", os: "iOS 26.5", model: "iPhone 17 Pro", timeZone: "Asia/Kolkata", fromScreen: "/cash-flow", recentRefs: ["7K2QXB"], privacyMode: true });
    assert.deepEqual([d.fixedIn, d.reply, d.repliedAt, d.statusChangedAt, d.followsUp, d.crashRef], [null, null, null, null, null, null]);
    assert.ok(!("userId" in d) && !("ticket" in d), JSON.stringify(d));
    assert.ok(!r.text.includes(me.id), "the reply names the user");
    const [stored] = (await reportsOf(me)).filter((f) => f.ref === d.ref);
    assert.equal(String(stored.userId), me.id);
});

test("create: an idea needs only a title; unticked context items are simply absent", async () => {
    const r = await me.send("POST", "/feedback", { kind: "idea", title: "Dark widgets", context: { appVersion: "2.9.0" } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.data.body, "");
    assert.equal(r.json.data.screen, null);
    assert.deepEqual(r.json.data.context, { appVersion: "2.9.0" });
});

test("create: the rules, each a 400 with its label", async () => {
    const cases: [unknown, string, string][] = [
        [bug("Hi"), "title", "Title needs at least 3 characters"],
        [bug("x".repeat(101)), "title", "Title can be at most 100 characters"],
        [{ ...bug(), body: "Too short" }, "body", "Description needs at least 10 characters"],
        [{ ...bug(), body: "x".repeat(2001) }, "body", "Description can be at most 2,000 characters"],
        [{ ...bug(), kind: "complaint" }, "kind", "Kind isn't one of the options"],
        [bug("\u200b\u200b\u200b"), "title", "Title needs at least 3 characters"],
        [bug("a\u200b\ufeff\u2060b"), "title", "Title needs at least 3 characters"],
        [{ ...bug(), body: "Too\u200b\u200b\u200b\u200b short" }, "body", "Description needs at least 10 characters"],
        [{ ...bug(), screen: "Some screen" }, "screen", MESSAGES.feedbackBadScreen],
        [{ ...bug(), screen: 7 }, "screen", MESSAGES.feedbackBadScreen],
        [{ ...bug(), context: { recentRefs: ["7K2QXB", "9QW4ZC", "3MHT7P", "4ABCDE"] } }, "context.recentRefs", "Device details can have at most 3 items"],
        [{ ...bug(), context: { timeZone: "Mars/Olympus" } }, "context.timeZone", "That time zone isn't recognised"],
        [{ ...bug(), crashRef: "not a ref" }, "crashRef", MESSAGES.feedbackBadCrashRef],
        [{ ...bug(), crashRef: 12 }, "crashRef", MESSAGES.feedbackBadCrashRef],
        [{ ...bug(), followsUp: "abc" }, "followsUp", MESSAGES.feedbackBadFollowsUp],
        [{ ...bug(), followsUp: 12 }, "followsUp", MESSAGES.feedbackBadFollowsUp],
    ];
    for (const [body, path, message] of cases) failed(await me.send("POST", "/feedback", body), 400, "invalid_input", { path, message });
    failed(await me.send("POST", "/feedback", { ...bug(), userId: other.id }), 400, "invalid_input", { message: MESSAGES.unexpectedField });
    failed(await me.send("POST", "/feedback", { ...bug(), context: { deviceName: "Asha's iPhone" } }), 400, "invalid_input", { message: MESSAGES.unexpectedField });
    assert.equal((await reportsOf(me)).filter((f) => f.title === "Budget bar is stuck").length, 0);
});

test("create: followsUp must be one of the sender's own reports", async () => {
    const first = (await me.send("POST", "/feedback", bug("Goal ring is wrong"))).json.data;
    const theirs = (await other.send("POST", "/feedback", bug("Their own report"))).json.data;
    const r = await me.send("POST", "/feedback", { kind: "other", title: "Re: Goal ring is wrong", followsUp: first._id });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.data.followsUp, first._id);
    for (const id of [theirs._id, MISSING]) {
        failed(await me.send("POST", "/feedback", { kind: "other", title: "Re: something", followsUp: id }), 400, "invalid_reference", { path: "followsUp" });
    }
});

test("Idempotency-Key: a double tap makes one report", async () => {
    const before = (await reportsOf(me)).length;
    await replayed(api, me.send, "POST", "/feedback", bug("Double tap"), { body: bug("Double tap 2") });
    assert.equal((await reportsOf(me)).length, before + 1);
});

test("daily limit: 5 sent reports per user, then 429 with Retry-After; refused ones don't count, and it is per user", async () => {
    const u = await api.user("feedback-daily");
    failed(await u.send("POST", "/feedback", bug("No")), 400, "invalid_input");
    for (let i = 0; i < 5; i += 1) {
        const r = await u.send("POST", "/feedback", { kind: "idea", title: `Idea number ${i}` });
        assert.equal(r.status, 201, `report ${i + 1}: ${r.text}`);
    }
    const over = await u.send("POST", "/feedback", { kind: "idea", title: "One too many" });
    failed(over, 429, "rate_limited", { message: MESSAGES.rateLimitedFeedback });
    assert.ok(Number(over.headers.get("retry-after")) > 23 * 60 * 60, over.headers.get("retry-after") ?? "no Retry-After");
    assert.equal((await other.send("POST", "/feedback", { kind: "idea", title: "Someone else" })).status, 201);
    assert.equal((await u.send("GET", "/feedback")).status, 200, "reading isn't limited");
});

test("daily limit: counted from stored reports, so a restart forgets nothing; a report a day old no longer counts", async () => {
    const u = await api.user("feedback-stored");
    const now = Date.now();
    const HOUR = 60 * 60 * 1000;
    // As if sent before a deploy: the 5th newest is 23 hours old, and one more is past the day.
    await api.db().collection("feedbacks").insertMany([1, 2, 3, 4, 23, 25].map((h, i) => ({
        userId: new ObjectId(u.id), ref: `DAY${String.fromCharCode(65 + i)}Q7`, kind: "idea", title: `Earlier ${h}`, body: "", status: "fixed",
        createdAt: new Date(now - h * HOUR), updatedAt: new Date(now),
    })));
    const over = await u.send("POST", "/feedback", { kind: "idea", title: "After the deploy" });
    failed(over, 429, "rate_limited", { message: MESSAGES.rateLimitedFeedback });
    const wait = Number(over.headers.get("retry-after"));
    assert.ok(wait > 0.9 * HOUR / 1000 && wait <= HOUR / 1000, String(wait));
    await api.db().collection("feedbacks").updateOne({ userId: new ObjectId(u.id), title: "Earlier 23" }, { $set: { createdAt: new Date(now - 24 * HOUR - 1000) } });
    assert.equal((await u.send("POST", "/feedback", { kind: "idea", title: "After the deploy" })).status, 201);
});

test("daily limit: replays of a stored report don't use the allowance, and still get their 201 after the 5th send", async () => {
    const u = await api.user("feedback-replays");
    const key = randomUUID();
    const first = await u.send("POST", "/feedback", { kind: "idea", title: "Sent once" }, keyed(key));
    assert.equal(first.status, 201, first.text);
    for (let i = 0; i < 19; i += 1) {
        const again = await u.send("POST", "/feedback", { kind: "idea", title: "Sent once" }, keyed(key));
        assert.deepEqual([again.status, again.headers.get("idempotent-replayed")], [201, "true"]);
    }
    for (let i = 1; i < 5; i += 1) {
        const r = await u.send("POST", "/feedback", { kind: "idea", title: `Another idea ${i}` });
        assert.equal(r.status, 201, `report ${i + 1}: ${r.text}`);
    }
    const late = await u.send("POST", "/feedback", { kind: "idea", title: "Sent once" }, keyed(key));
    assert.deepEqual([late.status, late.text, late.headers.get("idempotent-replayed")], [201, first.text, "true"]);
    const overKey = randomUUID();
    failed(await u.send("POST", "/feedback", { kind: "idea", title: "One too many" }, keyed(overKey)), 429, "rate_limited");
    assert.equal(await api.ro.col("idempotencyrecords").count({ userId: new ObjectId(u.id), key: overKey }), 0, "a refused send leaves its key free");
    assert.equal((await reportsOf(u)).length, 5);
});

test("one line: device details and the sender's name can't carry line breaks (a forged heading stays inline)", async () => {
    const u = await api.user("feedback-forge");
    const named = await u.send("PATCH", "/users/me", { name: "Eve\n## 99. Ref FAKE00\nTitle:" });
    assert.equal(named.status, 200, named.text);
    assert.equal(named.json.data.name, "Eve ## 99. Ref FAKE00 Title:");
    const r = await u.send("POST", "/feedback", {
        ...bug(),
        context: { appVersion: "2.9.0\n# H", build: "28\r\n", os: "iOS | # 1", model: "x\n\n## 98. Ref FAKE11\n", fromScreen: "/a\u2028## b" },
    });
    assert.equal(r.status, 201, r.text);
    assert.deepEqual(r.json.data.context, { appVersion: "2.9.0 # H", build: "28", os: "iOS | # 1", model: "x ## 98. Ref FAKE11", fromScreen: "/a ## b" });
    for (const v of Object.values(r.json.data.context as Record<string, string>)) assert.ok(!/[\n\r\u2028\u2029]/.test(v), v);
    assert.equal(r.json.data.body, bug().body, "the description is untouched");
});

test("open cap: 50 waiting reports refuse the 51st with 409; closing one frees a place", async () => {
    const u = await api.user("feedback-cap");
    // 50 at once can't go through the API (the daily limit is 5), so they are written directly,
    // older than a day so the daily limit doesn't answer first.
    const now = Date.now();
    await api.db().collection("feedbacks").insertMany(Array.from({ length: 50 }, (_, i) => ({
        userId: new ObjectId(u.id), ref: `CAP${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}2`, kind: "idea",
        title: `Waiting ${i}`, body: "", status: i % 2 ? "looking" : "received", createdAt: new Date(now - 2 * 86_400_000 - i * 1000), updatedAt: new Date(now),
    })));
    failed(await u.send("POST", "/feedback", { kind: "idea", title: "Fifty one" }), 409, "conflict", { message: MESSAGES.feedbackOpenCap });
    await api.db().collection("feedbacks").updateOne({ userId: new ObjectId(u.id), title: "Waiting 0" }, { $set: { status: "fixed", fixedIn: "2.9.1" } });
    assert.equal((await u.send("POST", "/feedback", { kind: "idea", title: "Fifty one" })).status, 201);
});

test("list: the sender's own, newest first, paged; one report by id; anyone else's is 404", async () => {
    const u = await api.user("feedback-list");
    const ids: string[] = [];
    for (const t of ["First report", "Second report", "Third report"]) ids.push((await u.send("POST", "/feedback", { kind: "idea", title: t })).json.data._id);
    const page1 = await u.send("GET", "/feedback?limit=2");
    assert.equal(page1.status, 200, page1.text);
    assert.deepEqual(page1.json.data.items.map((f: { title: string }) => f.title), ["Third report", "Second report"]);
    assert.deepEqual([page1.json.data.page, page1.json.data.limit, page1.json.data.total, page1.json.data.hasNextPage], [1, 2, 3, true]);
    const page2 = await u.send("GET", "/feedback?limit=2&page=2");
    assert.deepEqual(page2.json.data.items.map((f: { title: string }) => f.title), ["First report"]);
    for (const f of [...page1.json.data.items, ...page2.json.data.items]) assert.ok(!("userId" in f) && !("ticket" in f));

    const one = await u.send("GET", `/feedback/${ids[0]}`);
    assert.equal(one.status, 200, one.text);
    assert.equal(one.json.data.title, "First report");
    for (const id of [ids[0], MISSING, "nope"]) failed(await other.send("GET", `/feedback/${id}`), 404, "not_found", { message: "That report doesn't exist any more" });
    assert.ok(!(await other.send("GET", "/feedback")).text.includes(ids[0]));
});

test("block list: a listed user's report is 403 with the neutral sentence and nothing is stored; they still read their own", async () => {
    const u = await api.user("feedback-blocked");
    const mine = (await u.send("POST", "/feedback", { kind: "idea", title: "Before the block" })).json.data;
    process.env[BLOCKED] = ` ${MISSING}, ${u.id} ,`;
    const before = (await reportsOf(u)).length;
    const r = await u.send("POST", "/feedback", { kind: "idea", title: "After the block" }, keyed(randomUUID()));
    failed(r, 403, "forbidden", { message: MESSAGES.feedbackBlocked });
    assert.equal((await reportsOf(u)).length, before);
    assert.equal(await api.ro.col("idempotencyrecords").count({ userId: new ObjectId(u.id) }), 0, "no key was claimed");
    // Refused before anything is read: even a broken body gets the same answer.
    failed(await u.send("POST", "/feedback", { nonsense: true }), 403, "forbidden");

    const list = await u.send("GET", "/feedback");
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.data.items.map((f: { _id: string }) => f._id), [mine._id]);
    assert.equal((await u.send("GET", `/feedback/${mine._id}`)).status, 200);
    assert.equal((await u.send("GET", "/accounts")).status, 200, "the rest of the app keeps working");
    assert.equal((await u.send("POST", "/goals", { name: "Still saving", target: 1_000 })).status, 201);

    assert.equal((await other.send("POST", "/feedback", { kind: "idea", title: "Not on the list" })).status, 201, "an unlisted user is fine with the list set");
});

test("block list: unset or empty lists nobody", async () => {
    const u = await api.user("feedback-unblocked");
    delete process.env[BLOCKED];
    assert.equal((await u.send("POST", "/feedback", { kind: "idea", title: "Env unset" })).status, 201);
    process.env[BLOCKED] = "";
    assert.equal((await u.send("POST", "/feedback", { kind: "idea", title: "Env empty" })).status, 201);
    process.env[BLOCKED] = " , ";
    assert.equal((await u.send("POST", "/feedback", { kind: "idea", title: "Env commas" })).status, 201);
});

test("triage notice: a burst of reports is one unread notice with a count; once read, or later, the next one starts a new notice", async () => {
    const triager = await api.user("feedback-triager");
    const notices = () => api.ro.col("notifications").find<{ _id: ObjectId; title: string; body: string; link?: { screen: string; id?: string }; createdAt: Date }>({ userId: new ObjectId(triager.id), type: "feedbackUpdate" });
    const senders = await Promise.all(["feedback-burst-1", "feedback-burst-2", "feedback-burst-3"].map((t) => api.user(t)));
    process.env.TRIAGE_USER_IDS = triager.id;
    try {
        const first = (await senders[0].send("POST", "/feedback", bug("Burst one"))).json.data;
        let rows = await notices();
        assert.deepEqual(rows.map((n) => [n.title, n.body, n.link]), [["New bug report", "Open Triage to read it", { screen: "triage", id: first._id }]]);
        for (const s of senders.slice(1)) assert.equal((await s.send("POST", "/feedback", { kind: "idea", title: "Burst idea" })).status, 201);
        rows = await notices();
        assert.deepEqual(rows.map((n) => [n.title, n.body, n.link]), [["3 new reports", "Open Triage to read them", { screen: "triage" }]]);

        await api.db().collection("notifications").updateOne({ _id: rows[0]._id }, { $set: { readAt: new Date() } });
        const after = (await senders[0].send("POST", "/feedback", { kind: "idea", title: "After reading" })).json.data;
        rows = await notices();
        assert.equal(rows.length, 2);
        assert.deepEqual(rows.find((n) => n.link?.id === after._id)?.title, "New idea");

        // An unread notice older than the window doesn't take new reports.
        await api.db().collection("notifications").updateMany({ userId: new ObjectId(triager.id) }, { $set: { readAt: null, createdAt: new Date(Date.now() - 16 * 60_000) } });
        const late = (await senders[1].send("POST", "/feedback", { kind: "other", title: "Much later" })).json.data;
        rows = await notices();
        assert.equal(rows.length, 3);
        assert.equal(rows.find((n) => n.link?.id === late._id)?.title, "New report");
    } finally {
        delete process.env.TRIAGE_USER_IDS;
    }
});

test("backup: reports are not in the file, and a restore leaves them alone", async () => {
    const u = await api.user("feedback-backup");
    const sent = (await u.send("POST", "/feedback", bug("Kept through a restore"))).json.data;
    const backup = await u.send("GET", "/backup");
    assert.equal(backup.status, 200);
    assert.ok(!backup.text.includes("Kept through a restore") && !backup.text.includes(sent.ref), "the backup carries a report");
    const restored = await u.send("POST", "/backup/restore", { ...backup.json.data, confirm: true });
    assert.equal(restored.status, 200, restored.text);
    assert.deepEqual((await reportsOf(u)).map((f) => f.ref), [sent.ref]);
});

test("messages: the new sentences follow the message rules", () => {
    for (const m of [MESSAGES.rateLimitedFeedback, MESSAGES.feedbackOpenCap, MESSAGES.feedbackBlocked, MESSAGES.feedbackBadScreen, MESSAGES.feedbackBadCrashRef, MESSAGES.feedbackBadFollowsUp]) {
        assert.deepEqual(styleProblems(m), [], m);
    }
});
