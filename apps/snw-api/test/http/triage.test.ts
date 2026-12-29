import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { MESSAGES } from "../../src/utils/messages";

const api = useTestApi();

let triager: TestUser;
let asha: TestUser;
let other: TestUser;

before(async () => {
    await api.ready();
    triager = await api.user("triager");
    asha = await api.user("asha", { name: "Asha Rao" });
    other = await api.user("other", { name: "Someone Else" });
    process.env.SNW_TRIAGE_USER_IDS = `${new Types.ObjectId()},${triager.id}`;
});
after(() => { delete process.env.SNW_TRIAGE_USER_IDS; });

const report = async (u: TestUser, title: string, kind = "idea") => {
    const r = await u.send("POST", "/feedback", { kind, title, ...(kind === "bug" ? { body: "It broke when I saved it twice." } : {}) });
    assert.equal(r.status, 201, r.text);
    return r.json.data as { _id: string; ref: string };
};

describe("triage routes", () => {
    it("answer 404 route_not_found to anyone not listed, as an unknown route does, and 401 without a token", async () => {
        const r = await report(asha, "Asha's own report");
        const routes: [string, string, unknown?][] = [
            ["GET", "/triage/feedback"], ["GET", `/triage/feedback/${r._id}`],
            ["PATCH", `/triage/feedback/${r._id}`, { status: "looking" }], ["POST", "/triage/feedback/fixed", { ids: [r._id], fixedIn: "0.2.1" }],
        ];
        for (const [method, path, body] of routes) {
            const res = await asha.send(method, path, body);
            assert.deepEqual([res.status, res.json.code, res.json.message], [404, "route_not_found", MESSAGES.routeNotFound], `${method} ${path}`);
            assert.equal((await api.send(method, path, body)).status, 401);
        }
        const unknown = await asha.send("GET", "/no-such-route");
        assert.deepEqual([unknown.status, unknown.json.code], [404, "route_not_found"]);
        assert.equal((await api.db().collection("snw_feedback").findOne({ _id: new Types.ObjectId(r._id) }))?.status, "received");
    });

    it("lists every user's waiting reports oldest first, with the reporter's first name and no email", async () => {
        const one = await report(asha, "Workout saved twice", "bug");
        const two = await report(other, "Show protein next to calories");
        const list = await triager.send("GET", "/triage/feedback?status=open&limit=100");
        assert.equal(list.status, 200);
        const items = list.json.data.items as { _id: string; reporter: unknown; ticket: unknown }[];
        const ids = items.map((i) => i._id);
        assert.ok(ids.indexOf(one._id) < ids.indexOf(two._id), "oldest first");
        assert.deepEqual(items.find((i) => i._id === one._id)?.reporter, { firstName: "Asha", closed: false });
        assert.equal(list.json.data.open, list.json.data.total);
        assert.doesNotMatch(list.text, /@example\.test|"userId"/);
        const kind = await triager.send("GET", "/triage/feedback?status=all&kind=bug");
        assert.ok(kind.json.data.items.every((i: { kind: string }) => i.kind === "bug"));
    });

    it("shows a closed account's reports, marked closed", async () => {
        const leaving = await api.user("leaving", { name: "Leaving Soon" });
        const r = await report(leaving, "Can I use it on an iPad");
        api.resetLimits();
        assert.equal((await leaving.send("DELETE", "/me", { password: leaving.password })).status, 204);
        const d = await triager.send("GET", `/triage/feedback/${r._id}`);
        assert.deepEqual([d.status, d.json.data.reporter], [200, { firstName: "Leaving", closed: true }]);
    });

    it("sets status, version, ticket and reply; fixed needs a version, won't do needs a reply; the words can't change", async () => {
        const r = await report(asha, "Dish search missed chawal", "bug");
        const patch = (body: unknown) => triager.send("PATCH", `/triage/feedback/${r._id}`, body);

        const noVersion = await patch({ status: "fixed" });
        assert.deepEqual([noVersion.status, noVersion.json.message, noVersion.json.issues[0].path], [400, MESSAGES.feedbackFixedNeedsVersion, "fixedIn"]);
        const noReply = await patch({ status: "wontDo" });
        assert.deepEqual([noReply.status, noReply.json.message], [400, MESSAGES.feedbackWontDoNeedsReply]);
        for (const field of [{ title: "Changed" }, { body: "Changed" }, { userId: other.id }, { context: {} }, { kind: "idea" }]) {
            const res = await patch({ status: "looking", ...field });
            assert.deepEqual([res.status, res.json.message], [400, MESSAGES.unexpectedField], JSON.stringify(field));
        }
        assert.equal((await patch({ status: "fixed", fixedIn: "two" })).status, 400);

        const looking = await patch({ status: "looking" });
        assert.deepEqual([looking.status, looking.json.data.status], [200, "looking"]);
        const changedAt = looking.json.data.statusChangedAt;
        assert.ok(changedAt);

        const fixed = await patch({ status: "fixed", fixedIn: "0.2.1", ticket: 62, reply: "Thanks, chawal now matches." });
        assert.deepEqual(
            [fixed.json.data.status, fixed.json.data.fixedIn, fixed.json.data.ticket, fixed.json.data.reply],
            ["fixed", "0.2.1", 62, "Thanks, chawal now matches."],
        );
        assert.ok(fixed.json.data.repliedAt && fixed.json.data.statusChangedAt >= changedAt);

        // The sender sees the answer but never the ticket.
        const mine = await asha.send("GET", `/feedback/${r._id}`);
        assert.deepEqual([mine.json.data.status, mine.json.data.fixedIn, mine.json.data.reply], ["fixed", "0.2.1", "Thanks, chawal now matches."]);
        assert.ok(!("ticket" in mine.json.data));

        // Back to Looking at it clears the version.
        const back = await patch({ status: "looking" });
        assert.deepEqual([back.json.data.status, back.json.data.fixedIn], ["looking", null]);
        assert.equal((await triager.send("PATCH", `/triage/feedback/${new Types.ObjectId()}`, { status: "looking" })).status, 404);
    });

    it("marks waiting reports fixed in one go and skips ones already answered", async () => {
        const a = await report(asha, "First to fix");
        const b = await report(other, "Second to fix");
        const done = await report(other, "Already answered");
        await triager.send("PATCH", `/triage/feedback/${done._id}`, { status: "wontDo", reply: "Not for now." });
        const r = await triager.send("POST", "/triage/feedback/fixed", { ids: [a._id, b._id, done._id], fixedIn: "0.2.1" });
        assert.deepEqual([r.status, r.json.data], [200, { updated: 2, skipped: 1 }]);
        const after = await triager.send("GET", `/triage/feedback/${done._id}`);
        assert.equal(after.json.data.status, "wontDo");
        const none = await triager.send("POST", "/triage/feedback/fixed", { ids: [], fixedIn: "0.2.1" });
        assert.deepEqual([none.status, none.json.message], [400, "Pick at least one report"]);
    });

    it("lets a triage account past the 50-waiting cap", async () => {
        const docs = Array.from({ length: 50 }, (_, i) => ({ userId: new Types.ObjectId(triager.id), ref: `TRI${String(i).padStart(3, "0")}`, kind: "idea", title: "x", body: "", status: "received", createdAt: new Date() }));
        await api.db().collection("snw_feedback").insertMany(docs);
        assert.equal((await triager.send("POST", "/feedback", { kind: "idea", title: "Note to self" })).status, 201);
    });
});
