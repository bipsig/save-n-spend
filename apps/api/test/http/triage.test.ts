import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi, type TestUser } from "../harness";
import { MESSAGES, styleProblems } from "../../src/utils/messages";
import { MISSING, failed } from "./moneyChecks";

// Triage (SNS-250, FB-T3): /triage/feedback behind TRIAGE_USER_IDS, the notices a reporter
// gets, the push to triage accounts on a new report, and canTriage on the user.

const api = useTestApi();
const LIST = "TRIAGE_USER_IDS";

let sagnik: TestUser;
let asha: TestUser;
let ravi: TestUser;

before(async () => {
    await api.ready();
    sagnik = await api.user("triage");
    asha = await api.user("reporter");
    ravi = await api.user("reporter-2");
});

afterEach(() => {
    process.env[LIST] = sagnik.id;
    api.resetLimits();
});

const send = async (u: TestUser, body: Record<string, unknown>) => {
    const r = await u.send("POST", "/feedback", body);
    assert.equal(r.status, 201, r.text);
    return r.json.data as { _id: string; ref: string };
};
const bellOf = async (u: TestUser) => (await api.ro.col("notifications").find<{ _id: ObjectId; type: string; title: string; body: string; dedupeKey: string; link?: { screen: string; id?: string } }>({ userId: new ObjectId(u.id) }))
    .sort((a, b) => String(a._id).localeCompare(String(b._id)));
const feedbackRows = async (u: TestUser) => (await bellOf(u)).filter((n) => n.type === "feedbackUpdate");

test("gate: every triage route is a plain 404 for anyone not listed, and for everyone when the list is unset", async () => {
    const report = await send(asha, { kind: "idea", title: "Gate check" });
    const routes: [string, string, unknown?][] = [
        ["GET", "/triage/feedback"],
        ["GET", `/triage/feedback/${report._id}`],
        ["PATCH", `/triage/feedback/${report._id}`, { status: "looking" }],
        ["POST", "/triage/feedback/fixed", { ids: [report._id], fixedIn: "2.9.1" }],
    ];
    for (const env of [sagnik.id, "", undefined]) {
        if (env === undefined) delete process.env[LIST]; else process.env[LIST] = env;
        for (const [method, path, body] of routes) {
            failed(await asha.send(method, path, body), 404, "route_not_found", { message: MESSAGES.routeNotFound });
            if (env !== sagnik.id) failed(await sagnik.send(method, path, body), 404, "route_not_found");
        }
    }
    const stored = (await api.ro.col("feedbacks").find<{ status: string }>({ _id: new ObjectId(report._id) }))[0];
    assert.equal(stored.status, "received", "nothing changed");
});

test("canTriage: true only for a listed account, on /auth/me, /users/me and after a profile change", async () => {
    process.env[LIST] = ` ${MISSING},${sagnik.id} `;
    assert.equal((await sagnik.send("GET", "/auth/me")).json.data.canTriage, true);
    assert.equal((await sagnik.send("GET", "/users/me")).json.data.canTriage, true);
    assert.equal((await sagnik.send("PATCH", "/users/me", { name: "Sagnik" })).json.data.canTriage, true);
    assert.equal((await asha.send("GET", "/auth/me")).json.data.canTriage, false);
    delete process.env[LIST];
    assert.equal((await sagnik.send("GET", "/auth/me")).json.data.canTriage, false);
});

test("a new report tells each triage account by kind only, opening Triage", async () => {
    process.env[LIST] = sagnik.id;
    const report = await send(asha, { kind: "bug", title: "₹5,000 vanished from Savings", body: "It was there yesterday, now it's gone." });
    const row = (await feedbackRows(sagnik)).find((n) => n.link?.id === report._id);
    assert.ok(row, "no notice for the triage account");
    assert.deepEqual([row.title, row.body, row.link], ["New bug report", "Open Triage to read it", { screen: "triage", id: report._id }]);
    assert.ok(!JSON.stringify(row).includes("5,000") && !JSON.stringify(row).includes("vanished"));
    assert.equal((await feedbackRows(asha)).length, 0, "the reporter isn't told about their own report");
});

test("list: open oldest first with the reporter, closed newest first, kind filter, and the open count", async () => {
    process.env[LIST] = sagnik.id;
    await api.db().collection("feedbacks").deleteMany({});
    const first = await send(asha, { kind: "bug", title: "First bug", body: "Ten characters at least" });
    const second = await send(ravi, { kind: "idea", title: "Second idea" });
    const third = await send(asha, { kind: "idea", title: "Third idea" });
    assert.equal((await sagnik.send("PATCH", `/triage/feedback/${third._id}`, { status: "wontDo", reply: "Not for now" })).status, 200);

    const open = (await sagnik.send("GET", "/triage/feedback")).json.data;
    assert.deepEqual(open.items.map((f: { _id: string }) => f._id), [first._id, second._id]);
    assert.equal(open.open, 2);
    assert.equal(open.items[0].reporter.email, asha.email);
    assert.equal(open.items[0].reporter.name, "Test Runner");
    assert.ok("ticket" in open.items[0] && !("userId" in open.items[0]));

    const closed = (await sagnik.send("GET", "/triage/feedback?status=closed")).json.data;
    assert.deepEqual(closed.items.map((f: { _id: string }) => f._id), [third._id]);
    const ideas = (await sagnik.send("GET", "/triage/feedback?status=all&kind=idea")).json.data;
    assert.deepEqual(ideas.items.map((f: { _id: string }) => f._id), [third._id, second._id]);
    failed(await sagnik.send("GET", `/triage/feedback/${MISSING}`), 404, "not_found");
    assert.equal((await sagnik.send("GET", `/triage/feedback/${first._id}`)).json.data.reporter.email, asha.email);
});

test("PATCH: fixed needs a version, won't do needs a reply, and nothing the reporter wrote can change", async () => {
    process.env[LIST] = sagnik.id;
    const r = await send(asha, { kind: "bug", title: "Rules check", body: "Ten characters at least" });
    const path = `/triage/feedback/${r._id}`;
    failed(await sagnik.send("PATCH", path, { status: "fixed" }), 400, "invalid_input", { path: "fixedIn", message: MESSAGES.feedbackFixedNeedsVersion });
    failed(await sagnik.send("PATCH", path, { status: "wontDo" }), 400, "invalid_input", { path: "reply", message: MESSAGES.feedbackWontDoNeedsReply });
    failed(await sagnik.send("PATCH", path, { status: "wontDo", reply: "   " }), 400, "invalid_input", { path: "reply" });
    failed(await sagnik.send("PATCH", path, { status: "fixed", fixedIn: "soon" }), 400, "invalid_input", { path: "fixedIn" });
    failed(await sagnik.send("PATCH", path, { title: "Edited" }), 400, "invalid_input", { message: MESSAGES.unexpectedField });
    failed(await sagnik.send("PATCH", path, { reply: "x".repeat(1001) }), 400, "invalid_input", { path: "reply" });
    const stored = (await api.ro.col("feedbacks").find<{ status: string; title: string }>({ _id: new ObjectId(r._id) }))[0];
    assert.deepEqual([stored.status, stored.title], ["received", "Rules check"]);
    for (const m of [MESSAGES.feedbackFixedNeedsVersion, MESSAGES.feedbackWontDoNeedsReply]) assert.deepEqual(styleProblems(m), [], m);
});

test("PATCH: a status change or reply tells the reporter once, without their words; saving again doesn't", async () => {
    process.env[LIST] = sagnik.id;
    const r = await send(asha, { kind: "bug", title: "₹12,000 bill doubled", body: "The rent bill shows twice." });
    const path = `/triage/feedback/${r._id}`;
    const mine = async () => (await feedbackRows(asha)).filter((n) => n.link?.id === r._id);

    const looking = await sagnik.send("PATCH", path, { status: "looking", ticket: 301 });
    assert.equal(looking.status, 200, looking.text);
    assert.equal(looking.json.data.ticket, 301);
    assert.ok(looking.json.data.statusChangedAt);
    assert.equal((await sagnik.send("PATCH", path, { status: "looking", ticket: 301 })).status, 200);
    assert.deepEqual((await mine()).map((n) => n.title), ["We're looking at your bug report"], "a repeat save is not news");

    const replied = await sagnik.send("PATCH", path, { reply: "Thanks, this is SNS-301" });
    assert.ok(replied.json.data.repliedAt);
    const fixed = await sagnik.send("PATCH", path, { status: "fixed", fixedIn: "2.9.1" });
    assert.equal(fixed.json.data.status, "fixed");
    const titles = (await mine()).map((n) => n.title);
    assert.deepEqual(titles, ["We're looking at your bug report", "Sagnik replied to your bug report", "Your bug report is fixed in 2.9.1"]);
    for (const n of await mine()) {
        assert.ok(!/12,000|rent|doubled/.test(`${n.title} ${n.body}`), n.title);
        assert.deepEqual(n.link, { screen: "feedback", id: r._id });
    }

    // The reporter sees it in My reports; the ticket number stays internal.
    const theirs = (await asha.send("GET", `/feedback/${r._id}`)).json.data;
    assert.deepEqual([theirs.status, theirs.fixedIn, theirs.reply], ["fixed", "2.9.1", "Thanks, this is SNS-301"]);
    assert.ok(!("ticket" in theirs));

    // Moved off fixed, the version goes with it.
    const back = await sagnik.send("PATCH", path, { status: "looking" });
    assert.equal(back.json.data.fixedIn, null);

    // Back to Received with a new reply: the reply is the news. Back to Received alone: nothing.
    const before = (await mine()).length;
    assert.equal((await sagnik.send("PATCH", path, { status: "received", reply: "Reopened: it came back in 2.9.1" })).status, 200);
    assert.deepEqual((await mine()).slice(before).map((n) => n.title), ["Sagnik replied to your bug report"]);
    await sagnik.send("PATCH", path, { status: "looking" });
    const quiet = (await mine()).length;
    await sagnik.send("PATCH", path, { status: "received" });
    assert.equal((await mine()).length, quiet, "a status with nothing to say sends nothing");
});

test("an idea that ships is 'in 2.9.1'; won't do is a reply", async () => {
    process.env[LIST] = sagnik.id;
    const idea = await send(ravi, { kind: "idea", title: "Dark widgets" });
    await sagnik.send("PATCH", `/triage/feedback/${idea._id}`, { status: "fixed", fixedIn: "2.9.1" });
    const other = await send(ravi, { kind: "idea", title: "A light theme" });
    await sagnik.send("PATCH", `/triage/feedback/${other._id}`, { status: "wontDo", reply: "The app stays dark for now" });
    const rows = await feedbackRows(ravi);
    assert.equal(rows.find((n) => n.link?.id === idea._id)?.title, "Your idea is in 2.9.1");
    assert.equal(rows.find((n) => n.link?.id === other._id)?.title, "Sagnik replied to your idea");
});

test("bulk fixed: waiting reports become fixed in the version; answered and unknown ids are skipped", async () => {
    process.env[LIST] = sagnik.id;
    const a = await send(asha, { kind: "bug", title: "Bulk one", body: "Ten characters at least" });
    const b = await send(ravi, { kind: "other", title: "Bulk two" });
    const done = await send(ravi, { kind: "idea", title: "Bulk done" });
    await sagnik.send("PATCH", `/triage/feedback/${b._id}`, { status: "looking" });
    await sagnik.send("PATCH", `/triage/feedback/${done._id}`, { status: "wontDo", reply: "No" });
    const r = await sagnik.send("POST", "/triage/feedback/fixed", { ids: [a._id, b._id, done._id, MISSING], fixedIn: "2.9.2" });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.data, { updated: 2, skipped: 2 });
    const rows = await api.ro.col("feedbacks").find<{ _id: ObjectId; status: string; fixedIn: string | null }>({ _id: { $in: [a, b, done].map((x) => new ObjectId(x._id)) } });
    const by = Object.fromEntries(rows.map((x) => [String(x._id), [x.status, x.fixedIn]]));
    assert.deepEqual([by[a._id], by[b._id], by[done._id]], [["fixed", "2.9.2"], ["fixed", "2.9.2"], ["wontDo", null]]);
    assert.ok((await feedbackRows(asha)).some((n) => n.title === "Your bug report is fixed in 2.9.2"));
    failed(await sagnik.send("POST", "/triage/feedback/fixed", { ids: [], fixedIn: "2.9.2" }), 400, "invalid_input");
    failed(await sagnik.send("POST", "/triage/feedback/fixed", { ids: Array.from({ length: 51 }, () => MISSING), fixedIn: "2.9.2" }), 400, "invalid_input");
});

test("open cap: a triage account is exempt", async () => {
    process.env[LIST] = sagnik.id;
    const now = Date.now();
    const docs = (u: TestUser, tag: string) => Array.from({ length: 50 }, (_, i) => ({
        userId: new ObjectId(u.id), ref: `${tag}${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}3`, kind: "idea",
        title: `Waiting ${i}`, body: "", status: "received", createdAt: new Date(now - i), updatedAt: new Date(now),
    }));
    const other = await api.user("triage-cap");
    // 50 at once can't go through the API (the daily limit is 5), so they are written directly.
    await api.db().collection("feedbacks").insertMany([...docs(sagnik, "TCA"), ...docs(other, "TCB")]);
    assert.equal((await sagnik.send("POST", "/feedback", { kind: "idea", title: "Fifty one" })).status, 201);
    failed(await other.send("POST", "/feedback", { kind: "idea", title: "Fifty one" }), 409, "conflict");
});

test("the bell: a 2.9.0 app gets a report notice as a bill reminder's look; a later app gets the real type", async () => {
    process.env[LIST] = sagnik.id;
    const u = await api.user("triage-bell");
    const r = await send(u, { kind: "idea", title: "Bell check" });
    await sagnik.send("PATCH", `/triage/feedback/${r._id}`, { status: "looking" });
    const as = async (version: string) => ((await u.send("GET", "/notifications", undefined, { headers: { "X-App-Version": version } })).json.data.items as { type: string; link?: { id?: string } }[])
        .find((n) => n.link?.id === r._id)?.type;
    assert.equal(await as("2.9.0"), "billReminder");
    assert.equal(await as("2.9.1"), "feedbackUpdate");
});
