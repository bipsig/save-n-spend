import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi, type TestUser } from "../harness";
import { resetClock, setClock } from "./readHelpers";
import { runReminders } from "../../src/jobs/reminderJob";

// Contract for the date-only fields 2.8.9 stores as calendar days (gaps row 231): a bill's due
// day, a goal's target date and a holding's start. The 2.8.8 app sends an instant (midnight in
// the account zone) and reads the old field as an instant; 2.8.9 sends `YYYY-MM-DD`. Both
// shapes are accepted, both are answered with the old field still an instant, and changing the
// account's zone no longer moves the day.

const api = useTestApi();
afterEach(resetClock);
after(resetClock);

const IST = "Asia/Kolkata";
let u: TestUser;
let cat = "";

before(async () => {
    await api.ready();
    u = await api.user("c289-days");
    cat = await u.category("expense");
});

const zone = async (timeZone: string) => assert.equal((await u.send("PATCH", "/users/me", { prefs: { timeZone } })).status, 200);
type Bill = { _id: string; dueDate: string; dueDay: string; anchorDay: number; status: string; settled: boolean };
const listed = async (id: string) => ((await u.send("GET", "/bills")).json.data as Bill[]).find((b) => b._id === id)!;
type Goal = { _id: string; deadline: string | null; deadlineDay?: string | null };
const goal = async (id: string) => ((await u.send("GET", "/goals")).json.data as Goal[]).find((g) => g._id === id)!;

test("bill: the 2.8.8 instant and the 2.8.9 day store the same day and reply the same instant", async () => {
    setClock("2026-11-20T06:30:00Z");
    await zone(IST);
    const old = await u.send("POST", "/bills", { name: "Old app", amount: 1_000, dueDate: "2026-11-30T18:30:00.000Z", recurring: true, frequency: "monthly", category: cat });
    const now = await u.send("POST", "/bills", { name: "New app", amount: 1_000, dueDate: "2026-12-01", recurring: true, frequency: "monthly", category: cat });
    for (const r of [old, now]) {
        assert.equal(r.status, 201, r.text);
        assert.deepEqual([r.json.data.dueDay, r.json.data.dueDate, r.json.data.anchorDay], ["2026-12-01", "2026-11-30T18:30:00.000Z", 1]);
    }
    const [stored] = await api.ro.col("bills").find<{ dueDay: string; dueDate: Date }>({ _id: new ObjectId(now.json.data._id) });
    assert.deepEqual([stored.dueDay, stored.dueDate.toISOString()], ["2026-12-01", "2026-11-30T18:30:00.000Z"]);
    // An edit from either app with a new day moves it; the reply is still an instant.
    const edited = await u.send("PATCH", `/bills/${old.json.data._id}`, { dueDate: "2026-12-05" });
    assert.deepEqual([edited.json.data.dueDay, edited.json.data.dueDate], ["2026-12-05", "2026-12-04T18:30:00.000Z"]);
    const editedOld = await u.send("PATCH", `/bills/${now.json.data._id}`, { dueDate: "2026-12-06T18:30:00.000Z" });
    assert.deepEqual([editedOld.json.data.dueDay, editedOld.json.data.dueDate], ["2026-12-07", "2026-12-06T18:30:00.000Z"]);
});

test("bill: moving the account to London or LA keeps the due day, a bill saved before 2.8.9 included (gaps row 231)", async () => {
    setClock("2026-11-20T06:30:00Z");
    await zone(IST);
    const r = await u.send("POST", "/bills", { name: "Rent", amount: 1_000, dueDate: "2026-12-01", recurring: true, frequency: "monthly", category: cat });
    // A bill as 2.8.8 stored it: only the instant, midnight in Kolkata.
    const legacy = new ObjectId();
    await api.db().collection("bills").insertOne({ _id: legacy, userId: new ObjectId(u.id), name: "Legacy", amount: 1_000, category: new ObjectId(cat), dueDate: new Date("2026-11-30T18:30:00Z"), lastPaidAt: null, status: "pending", recurring: true, frequency: "monthly", createdAt: new Date(), updatedAt: new Date() });
    assert.equal((await listed(String(legacy))).dueDay, "2026-12-01");
    for (const [z, midnight] of [
        ["Europe/London", "2026-12-01T00:00:00.000Z"],
        ["America/Los_Angeles", "2026-12-01T08:00:00.000Z"],
        ["Pacific/Auckland", "2026-11-30T11:00:00.000Z"],
        ["Pacific/Kiritimati", "2026-11-30T10:00:00.000Z"],
    ] as const) {
        await zone(z);
        const b = await listed(r.json.data._id);
        assert.deepEqual([b.dueDay, b.dueDate], ["2026-12-01", midnight], z);
        // Given its day on the first read in Kolkata, and re-anchored with every zone change.
        const l = await listed(String(legacy));
        assert.deepEqual([l.dueDay, l.dueDate], ["2026-12-01", midnight], `legacy in ${z}`);
    }
    await zone(IST);
});

test("bill on the 31st: paid in January, due 28 Feb; paid then, due 31 Mar (gaps row 229)", async () => {
    setClock("2027-01-31T06:30:00Z");
    const me = await api.user("c289-anchor");
    const bank = await me.account("Bank", { startingBalance: 1_000_000 });
    const r = await me.send("POST", "/bills", { name: "Rent", amount: 1_000, dueDate: "2027-01-31", recurring: true, frequency: "monthly", category: await me.category("expense") });
    const id = r.json.data._id as string;
    // A token lasts 7 days, so each step signs in again under the moved clock.
    const as = async () => ({ token: (await api.send("POST", "/auth/login", { email: me.email, password: me.password })).json.data.accessToken as string });
    const pay = async () => {
        const p = await me.send("POST", `/bills/${id}/pay`, { account: bank }, await as());
        assert.equal(p.status, 200, p.text);
        return [p.json.data.dueDay, p.json.data.anchorDay];
    };
    assert.deepEqual(await pay(), ["2027-02-28", 31]);
    setClock("2027-02-28T06:30:00Z");
    assert.deepEqual(await pay(), ["2027-03-31", 31]);
    // Skipping steps the same way.
    setClock("2027-03-31T06:30:00Z");
    const s = await me.send("POST", `/bills/${id}/skip`, {}, await as());
    assert.deepEqual([s.status, s.json.data.dueDay], [200, "2027-04-30"]);
    // Renaming sends the day back unchanged: the anchor stays the 31st.
    const renamed = await me.send("PATCH", `/bills/${id}`, { name: "Flat rent", dueDate: "2027-04-30" }, await as());
    assert.deepEqual([renamed.json.data.dueDay, renamed.json.data.anchorDay], ["2027-04-30", 31]);
});

test("bill due early next month: reminded, listed and payable alike; paying early settles it (gaps row 230)", async () => {
    // 30 Nov, 23:44 in India.
    setClock("2026-11-30T18:14:00Z");
    const me = await api.user("c289-early");
    const bank = await me.account("Bank", { startingBalance: 1_000_000 });
    const cat2 = await me.category("expense");
    const r = await me.send("POST", "/bills", { name: "Rent", amount: 1_000, dueDate: "2026-12-03", recurring: true, frequency: "monthly", category: cat2, reminderDays: 3 });
    assert.deepEqual([r.status, r.json.data.settled], [201, false], r.text);
    const row = async () => ((await me.send("GET", "/bills")).json.data as Bill[]).find((b) => b._id === r.json.data._id)!;
    assert.deepEqual([(await row()).status, (await row()).settled], ["pending", false]);
    await runReminders(new Date());
    const nudges = await api.ro.col("notifications").find<{ dedupeKey: string }>({ userId: new ObjectId(me.id) });
    assert.deepEqual(nudges.map((n) => n.dedupeKey), [`bill:${r.json.data._id}:due:2026-12-03`]);

    const paid = await me.send("POST", `/bills/${r.json.data._id}/pay`, { account: bank });
    assert.deepEqual([paid.status, paid.json.data.dueDay, paid.json.data.settled], [200, "2027-01-03", true], paid.text);
    assert.deepEqual([(await row()).status, (await row()).settled], ["paid", true]);
    assert.equal((await me.send("POST", `/bills/${r.json.data._id}/pay`, { account: bank })).status, 409, "January's is not payable in November");
    assert.equal((await me.send("POST", `/bills/${r.json.data._id}/skip`, {})).status, 409);
    // December was paid for: still settled through the month, open again inside the lead.
    setClock("2026-12-15T06:30:00Z");
    const mid = ((await me.send("GET", "/bills", undefined, { token: (await api.send("POST", "/auth/login", { email: me.email, password: me.password })).json.data.accessToken })).json.data as Bill[])[0];
    assert.equal(mid.settled, true);
    setClock("2026-12-31T06:30:00Z");
    const token = (await api.send("POST", "/auth/login", { email: me.email, password: me.password })).json.data.accessToken as string;
    const late = ((await me.send("GET", "/bills", undefined, { token })).json.data as Bill[])[0];
    assert.deepEqual([late.settled, late.status], [false, "pending"]);
    assert.equal((await me.send("POST", `/bills/${r.json.data._id}/skip`, {}, { token })).status, 200);
});

test("Goal watch: a month on from 30 Jan or 31 Oct is the end of the next month (gaps row 232)", async () => {
    for (const [created, at, projected] of [
        ["2027-01-10T06:30:00Z", "2027-01-30T06:30:00Z", "2027-02-28T06:30:00.000Z"],
        ["2026-10-20T06:30:00Z", "2026-10-31T06:30:00Z", "2026-11-30T06:30:00.000Z"],
    ] as const) {
        setClock(created);
        const me = await api.user("c289-goalwatch");
        const g = await me.send("POST", "/goals", { name: "Laptop", target: 200_000 });
        await me.send("POST", `/goals/${g.json.data._id}/contribute`, { amount: 100_000 });
        setClock(at);
        const token = (await api.send("POST", "/auth/login", { email: me.email, password: me.password })).json.data.accessToken as string;
        const watch = (await me.send("GET", "/dashboard/insights", undefined, { token })).json.data.forYou.goalWatch;
        assert.deepEqual([watch.monthsNeeded, watch.projectedDate], [1, projected], at);
    }
});

test("trip close range starts on the trip's first day west and east of UTC (gaps row 233)", async () => {
    setClock("2026-10-06T20:00:00Z");
    const me = await api.user("c289-trip-close");
    const friend = await me.account("Ravi", { type: "person", startingBalance: 0 });
    for (const z of ["America/Los_Angeles", "Pacific/Kiritimati", IST]) {
        assert.equal((await me.send("PATCH", "/users/me", { prefs: { timeZone: z } })).status, 200);
        const t = await me.send("POST", "/trips", { name: "Goa", startDate: "2026-10-01", endDate: "2026-10-05", members: [friend], budget: null });
        const close = (closedOn: string) => me.send("POST", `/trips/${t.json.data._id}/close`, { letGo: [], closedOn });
        const early = await close("2026-09-30");
        assert.deepEqual([early.status, early.json.issues?.[0]?.path], [400, "closedOn"], `${z}: the day before the trip`);
        assert.equal((await close("2026-10-01")).status, 200, z);
    }
});

test("Splitwise rows land at noon on their own day in the account zone (gaps row 156)", async () => {
    setClock("2026-12-10T06:30:00Z");
    for (const [z, day, noon] of [
        ["Pacific/Auckland", "2026-12-05", "2026-12-04T23:00:00.000Z"],
        ["Pacific/Kiritimati", "2026-07-05", "2026-07-04T22:00:00.000Z"],
        ["America/Los_Angeles", "2026-12-05", "2026-12-05T20:00:00.000Z"],
        [IST, "2026-12-05", "2026-12-05T06:30:00.000Z"],
    ] as const) {
        const me = await api.user("c289-import");
        assert.equal((await me.send("PATCH", "/users/me", { prefs: { timeZone: z } })).status, 200);
        const asha = await me.account("Asha Rao", { type: "person", startingBalance: 0 });
        const t = await me.send("POST", "/trips", { name: "Trip", startDate: "2026-06-01", endDate: "2026-12-10", members: [asha], budget: null });
        const csv = ["Date,Description,Category,Cost,Currency,Test Runner,Asha Rao", "", `${day},Cab,Taxi,500.00,INR,-250.00,250.00`].join("\n");
        const mapping = { "Test Runner": "me", "Asha Rao": asha };
        const pre = await me.send("POST", `/trips/${t.json.data._id}/import/preview`, { csv, mapping });
        const key = (pre.json.data.rows as { key: string }[])[0].key;
        const c = await me.send("POST", `/trips/${t.json.data._id}/import/commit`, { csv, mapping, decisions: [{ key, action: "import", category: null }] });
        assert.equal(c.status, 200, c.text);
        const [e] = await api.ro.col("tripexpenses").find<{ occurredAt: Date }>({ tripId: new ObjectId(t.json.data._id) });
        assert.equal(e.occurredAt.toISOString(), noon, z);
    }
});

test("goal: both shapes give the same target day; null clears both; a zone change keeps it", async () => {
    setClock("2026-11-20T06:30:00Z");
    await zone(IST);
    const a = await u.send("POST", "/goals", { name: "Old app", target: 10_000, deadline: "2027-03-30T18:30:00.000Z" });
    const b = await u.send("POST", "/goals", { name: "New app", target: 10_000, deadline: "2027-03-31" });
    for (const r of [a, b]) {
        assert.equal(r.status, 201, r.text);
        assert.deepEqual([r.json.data.deadlineDay, r.json.data.deadline], ["2027-03-31", "2027-03-30T18:30:00.000Z"]);
    }
    await zone("America/Los_Angeles");
    assert.deepEqual([(await goal(b.json.data._id)).deadlineDay, (await goal(b.json.data._id)).deadline], ["2027-03-31", "2027-03-31T07:00:00.000Z"]);
    const cleared = await u.send("PATCH", `/goals/${b.json.data._id}`, { deadline: null });
    assert.deepEqual([cleared.status, cleared.json.data.deadline, cleared.json.data.deadlineDay], [200, null, null]);
    failed400(await u.send("POST", "/goals", { name: "Bad", target: 1, deadline: "2027-02-30" }), "deadline");
    await zone(IST);
});

test("holding start: both shapes, a day after today refused, and the hub reads the day", async () => {
    setClock("2026-11-20T06:30:00Z");
    await zone(IST);
    const a = await u.send("POST", "/accounts", { name: "Old app fund", type: "investment", startingBalance: 1_000, investedSince: "2026-02-28T18:30:00.000Z", investedHow: "lump" });
    const b = await u.send("POST", "/accounts", { name: "New app fund", type: "investment", startingBalance: 1_000, investedSince: "2026-03-01", investedHow: "lump" });
    for (const r of [a, b]) {
        assert.equal(r.status, 201, r.text);
        assert.deepEqual([r.json.data.investedSinceDay, r.json.data.investedSince], ["2026-03-01", "2026-02-28T18:30:00.000Z"]);
    }
    // Today in Kolkata is 20 Nov: the 20th is fine, the 21st is refused.
    assert.equal((await u.send("PATCH", `/investments/${b.json.data._id}/basis`, { investedSince: "2026-11-20" })).status, 200);
    failed400(await u.send("PATCH", `/investments/${b.json.data._id}/basis`, { investedSince: "2026-11-21" }), "investedSince");
    await u.send("PATCH", `/investments/${b.json.data._id}/basis`, { investedSince: "2026-03-01" });
    await zone("America/Los_Angeles");
    const hub = (await u.send("GET", "/investments")).json.data.holdings as { accountId: string; investedSince: string }[];
    assert.equal(hub.find((h) => h.accountId === b.json.data._id)!.investedSince, "2026-03-01T08:00:00.000Z", "still 1 Mar, now LA's midnight");
    await zone(IST);
});

test("records saved before 2.8.9 keep their day through a zone change they were never read before (gaps row 231)", async () => {
    setClock("2026-11-20T06:30:00Z");
    const me = await api.user("c290-legacy");
    const oid = new ObjectId(me.id);
    const [bill, goalId, fund] = [new ObjectId(), new ObjectId(), new ObjectId()];
    // As 2.8.8 stored them in Kolkata: only the instants, each midnight there.
    await api.db().collection("bills").insertOne({ _id: bill, userId: oid, name: "Legacy", amount: 1_000, category: new ObjectId(await me.category("expense")), dueDate: new Date("2026-11-30T18:30:00Z"), lastPaidAt: null, status: "pending", recurring: true, frequency: "monthly", createdAt: new Date(), updatedAt: new Date() });
    await api.db().collection("goals").insertOne({ _id: goalId, userId: oid, name: "Legacy goal", target: 10_000, saved: 0, deadline: new Date("2027-01-09T18:30:00Z"), isArchived: false, createdAt: new Date(), updatedAt: new Date() });
    await api.db().collection("accounts").insertOne({ _id: fund, userId: oid, name: "Legacy fund", type: "investment", balance: 1_000, startingBalance: 1_000, investedSince: new Date("2026-06-25T18:30:00Z"), investedHow: "lump", isArchived: false, order: 9, createdAt: new Date(), updatedAt: new Date() });
    const updatedAt = (await api.ro.col("bills").find<{ updatedAt: Date }>({ _id: bill }))[0].updatedAt;

    assert.equal((await me.send("PATCH", "/users/me", { prefs: { timeZone: "America/Los_Angeles" } })).status, 200);
    const b = ((await me.send("GET", "/bills")).json.data as Bill[]).find((x) => x._id === String(bill))!;
    assert.deepEqual([b.dueDay, b.dueDate], ["2026-12-01", "2026-12-01T08:00:00.000Z"]);
    const g = ((await me.send("GET", "/goals")).json.data as Goal[]).find((x) => x._id === String(goalId))!;
    assert.deepEqual([g.deadlineDay, g.deadline], ["2027-01-10", "2027-01-10T08:00:00.000Z"]);
    const acct = ((await me.send("GET", "/accounts")).json.data as { _id: string; investedSince: string; investedSinceDay: string }[]).find((x) => x._id === String(fund))!;
    assert.deepEqual([acct.investedSinceDay, acct.investedSince, "investedSinceDayAt" in acct], ["2026-06-26", "2026-06-26T07:00:00.000Z", false]);
    const hub = (await me.send("GET", "/investments")).json.data.holdings as { accountId: string; investedSince: string }[];
    assert.equal(hub.find((h) => h.accountId === String(fund))!.investedSince, "2026-06-26T07:00:00.000Z");

    // Stored, with the instant rewritten for the 2.8.8 API, and without moving updatedAt.
    const [stored] = await api.ro.col("bills").find<{ dueDay: string; dueDate: Date; dueDayAt: Date; updatedAt: Date }>({ _id: bill });
    assert.deepEqual([stored.dueDay, stored.dueDate.toISOString(), stored.dueDayAt.toISOString()], ["2026-12-01", "2026-12-01T08:00:00.000Z", "2026-12-01T08:00:00.000Z"]);
    assert.equal(stored.updatedAt.getTime(), updatedAt.getTime());
});

test("bill: saving the same day stores the day and the instant written with it (gaps row 231)", async () => {
    setClock("2026-11-20T06:30:00Z");
    const me = await api.user("c290-sameday");
    const id = new ObjectId();
    await api.db().collection("bills").insertOne({ _id: id, userId: new ObjectId(me.id), name: "Legacy", amount: 1_000, category: new ObjectId(await me.category("expense")), dueDate: new Date("2026-12-14T18:30:00Z"), lastPaidAt: null, status: "pending", recurring: true, frequency: "monthly", createdAt: new Date(), updatedAt: new Date() });
    const r = await me.send("PATCH", `/bills/${id}`, { name: "Renamed", dueDate: "2026-12-15" });
    assert.deepEqual([r.status, r.json.data.dueDay, r.json.data.anchorDay, "dueDayAt" in r.json.data], [200, "2026-12-15", 15, false], r.text);
    const [stored] = await api.ro.col("bills").find<{ dueDay: string; dueDayAt: Date }>({ _id: id });
    assert.deepEqual([stored.dueDay, stored.dueDayAt?.toISOString()], ["2026-12-15", "2026-12-14T18:30:00.000Z"]);
});

test("rolling forward after a rollback to 2.8.8 keeps 2.8.8's edits and pays nothing twice (gaps row 240)", async () => {
    // 1 Dec in Kolkata, as verify-2.8.9 R1 ran it.
    setClock("2026-12-01T06:30:00Z");
    const me = await api.user("c290-rollback");
    const bank = await me.account("Bank", { startingBalance: 10_000_000 });
    const c = await me.category("expense");
    const mk = async (b: object) => (await me.send("POST", "/bills", { amount: 1_000, category: c, account: bank, reminderDays: 3, ...b })).json.data._id as string;
    const A = await mk({ name: "A monthly 31st", dueDate: "2026-12-31", recurring: true, frequency: "monthly" });
    const E = await mk({ name: "E edited", dueDate: "2026-12-14", recurring: true, frequency: "monthly" });
    const G = (await me.send("POST", "/goals", { name: "Goal", target: 100_000, deadline: "2027-03-31" })).json.data._id as string;
    const H = (await me.send("POST", "/accounts", { name: "Fund", type: "investment", startingBalance: 50_000, investedSince: "2026-03-01", investedHow: "sip" })).json.data._id as string;

    // What the 2.8.8 API writes, which knows only the instants: it pays A (31 Dec -> 31 Jan,
    // one expense), edits E to 20 Dec, the goal to 31 May and the holding start to 1 Jun.
    const db = api.db();
    await db.collection("bills").updateOne({ _id: new ObjectId(A) }, { $set: { dueDate: new Date("2027-01-30T18:30:00Z"), lastPaidAt: new Date() } });
    await db.collection("transactions").insertOne({ userId: new ObjectId(me.id), type: "expense", amount: 1_000, account: new ObjectId(bank), category: new ObjectId(c), title: "A monthly 31st", occurredAt: new Date(), createdAt: new Date(), updatedAt: new Date() });
    await db.collection("accounts").updateOne({ _id: new ObjectId(bank) }, { $inc: { balance: -1_000 } });
    await db.collection("bills").updateOne({ _id: new ObjectId(E) }, { $set: { dueDate: new Date("2026-12-19T18:30:00Z") } });
    await db.collection("goals").updateOne({ _id: new ObjectId(G) }, { $set: { deadline: new Date("2027-05-30T18:30:00Z") } });
    await db.collection("accounts").updateOne({ _id: new ObjectId(H) }, { $set: { investedSince: new Date("2026-05-31T18:30:00Z") } });

    // Back on this API.
    const bills = (await me.send("GET", "/bills")).json.data as Bill[];
    const a = bills.find((b) => b._id === A)!;
    assert.deepEqual([a.dueDay, a.anchorDay, a.settled], ["2027-01-31", 31, true], "A is January's now, and December's is paid");
    assert.equal(bills.find((b) => b._id === E)!.dueDay, "2026-12-20");
    assert.equal(((await me.send("GET", "/goals")).json.data as Goal[]).find((g) => g._id === G)!.deadlineDay, "2027-05-31");
    const accts = (await me.send("GET", "/accounts")).json.data as { _id: string; investedSinceDay: string }[];
    assert.equal(accts.find((x) => x._id === H)!.investedSinceDay, "2026-06-01");
    const hub = (await me.send("GET", "/investments")).json.data.holdings as { accountId: string; investedSince: string }[];
    assert.equal(hub.find((h) => h.accountId === H)!.investedSince, "2026-05-31T18:30:00.000Z", "/accounts and /investments agree");

    assert.equal((await me.send("POST", `/bills/${A}/pay`, { account: bank })).status, 409, "December's is not paid again");
    const spent = await api.ro.col("transactions").find({ userId: new ObjectId(me.id), title: "A monthly 31st" });
    assert.equal(spent.length, 1);
    // January's opens inside its lead and is paid once, then moves to February on the anchor.
    setClock("2027-01-29T06:30:00Z");
    const token = (await api.send("POST", "/auth/login", { email: me.email, password: me.password })).json.data.accessToken as string;
    const jan = await me.send("POST", `/bills/${A}/pay`, { account: bank }, { token });
    assert.deepEqual([jan.status, jan.json.data.dueDay], [200, "2027-02-28"], jan.text);
    assert.equal((await me.send("POST", `/bills/${A}/pay`, { account: bank }, { token })).status, 409);
});

const failed400 = (r: { status: number; json: { code: string; issues?: { path: string }[] } }, path: string) => {
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.equal(r.json.code, "invalid_input");
    assert.equal(r.json.issues?.[0]?.path, path);
};
