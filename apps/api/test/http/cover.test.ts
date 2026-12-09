import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi, type TestUser } from "../harness";
import { failed, resetClock, setClock, tripWithExpense } from "./readHelpers";
import { runReminders } from "../../src/jobs/reminderJob";

// Returns and warranties (2.9.0, design 4): the two dates on an expense and their limits in the
// user's zone, Mark returned with its refund in one transaction, Undo, deleting either side,
// the list, the reminders and their dedupe, backup, and what an older app's edit does.

const api = useTestApi();
afterEach(() => resetClock());

// Thu, 3 Dec 2026 12:00 IST.
const DEC3 = "2026-12-03T06:30:00.000Z";

type Tx = { _id: string; amount: number; returnBy?: string | null; warrantyUntil?: string | null; returnedOn?: string | null; refundId?: string | null; refundOf?: string | null; category: string; account: string; type: string; title: string };
const get = async (u: TestUser, id: string): Promise<Tx> => (await u.send("GET", `/transactions/${id}`)).json.data;
const balance = async (u: TestUser, id: string): Promise<number> => (await u.send("GET", `/accounts/${id}`)).json.data.balance;
const buy = async (u: TestUser, account: string, extra: Record<string, unknown> = {}) => {
    const r = await u.send("POST", "/transactions", { type: "expense", amount: 249_900, account, category: await u.category("expense"), title: "Noise smartwatch", occurredAt: "2026-11-30T14:10:00.000Z", ...extra });
    return r;
};
const bought = async (u: TestUser, account: string, extra: Record<string, unknown> = {}): Promise<string> => {
    const r = await buy(u, account, extra);
    assert.equal(r.status, 201, r.text);
    return r.json.data._id;
};

let me: TestUser;
let card: string;
let bank: string;
before(async () => {
    await api.ready();
    setClock(DEC3);
    me = await api.user("cover");
    card = await me.account("ICICI Rupay", { type: "credit_card", startingBalance: 0 });
    bank = await me.account("UCO Savings", { startingBalance: 10_000_000 });
    resetClock();
});

test("an expense takes Return by and Warranty until; their limits come from the purchase day", async () => {
    setClock(DEC3);
    const id = await bought(me, card, { returnBy: "2026-12-07", warrantyUntil: "2027-11-30" });
    const t = await get(me, id);
    assert.deepEqual([t.returnBy, t.warrantyUntil, t.returnedOn ?? null], ["2026-12-07", "2027-11-30", null]);
    const check = async (body: Record<string, unknown>, path: string, message: string) => {
        const r = await buy(me, card, body);
        failed(r, 400, "invalid_input", message);
        assert.equal(r.json.issues[0].path, path);
    };
    await check({ returnBy: "2026-11-29" }, "returnBy", "Return by can't be before the purchase");
    await check({ returnBy: "2027-12-01" }, "returnBy", "Return by can be at most a year after the purchase");
    await check({ warrantyUntil: "2036-12-01" }, "warrantyUntil", "Warranty until can be at most 10 years after the purchase");
    assert.equal((await buy(me, card, { returnBy: "2027-11-30", warrantyUntil: "2036-11-30" })).status, 201);
    failed(await buy(me, card, { returnBy: "30 Nov" }), 400, "invalid_input");
    // Expenses only.
    failed(await me.send("POST", "/transactions", { type: "income", amount: 1, account: bank, category: await me.category("income"), title: "Pay", returnBy: "2026-12-07" }), 400, "invalid_input");
    failed(await me.send("POST", "/transactions", { type: "transfer", amount: 1, account: bank, toAccount: card, warrantyUntil: "2027-01-01" }), 400, "invalid_input");
});

test("the purchase day is the user's own: 1 Dec 05:00 UTC is 1 Dec in Kolkata, 30 Nov in Los Angeles", async () => {
    setClock(DEC3);
    const at = { occurredAt: "2026-12-01T05:00:00.000Z", returnBy: "2026-11-30" };
    failed(await buy(me, card, at), 400, "invalid_input", "Return by can't be before the purchase");
    const la = await api.user("cover-la");
    assert.equal((await la.send("PATCH", "/users/me", { prefs: { timeZone: "America/Los_Angeles" } })).status, 200);
    const laCard = await la.account("Card", { type: "credit_card", startingBalance: 0 });
    assert.equal((await buy(la, laCard, at)).status, 201);
});

test("editing: dates change or clear, are checked only when sent, and stay expenses-only", async () => {
    setClock(DEC3);
    const id = await bought(me, card, { returnBy: "2026-12-07" });
    assert.equal((await me.send("PATCH", `/transactions/${id}`, { warrantyUntil: "2028-11-30" })).status, 200);
    assert.equal((await get(me, id)).warrantyUntil, "2028-11-30");
    assert.equal((await me.send("PATCH", `/transactions/${id}`, { returnBy: null })).status, 200);
    assert.equal((await get(me, id)).returnBy, null);
    failed(await me.send("PATCH", `/transactions/${id}`, { warrantyUntil: "2026-11-01" }), 400, "invalid_input", "Warranty until can't be before the purchase");
    // A 2.8.9 edit of When alone is never refused over a date it doesn't know about, and keeps them.
    assert.equal((await me.send("PATCH", `/transactions/${id}`, { occurredAt: "2029-01-01T06:30:00.000Z", amount: 250_000 })).status, 200);
    assert.equal((await get(me, id)).warrantyUntil, "2028-11-30");
    const pay = await me.send("POST", "/transactions", { type: "income", amount: 1, account: bank, category: await me.category("income"), title: "Pay" });
    failed(await me.send("PATCH", `/transactions/${pay.json.data._id}`, { returnBy: "2026-12-07" }), 400, "invalid_input");
});

test("Mark returned: the refund is an income in Refunds, linked both ways, in one write", async () => {
    setClock(DEC3);
    const id = await bought(me, card, { returnBy: "2026-12-07", warrantyUntil: "2027-11-30" });
    const before = await balance(me, card);
    const r = await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 249_900, account: card } }, { headers: { "Idempotency-Key": "cover-mark-1" } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.returnedOn, "2026-12-03");
    const refund = await get(me, r.json.data.refundId);
    assert.equal(refund.type, "income");
    assert.equal(refund.amount, 249_900);
    assert.equal(refund.refundOf, id);
    assert.equal(refund.title, "Refund · Noise smartwatch");
    const cats = (await me.send("GET", "/categories")).json.data as { _id: string; name: string; kind: string }[];
    assert.equal(cats.find((c) => c._id === refund.category)?.name, "Refunds");
    assert.equal(await balance(me, card), before + 249_900);
    // The same key again: the stored reply, no second refund.
    const again = await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 249_900, account: card } }, { headers: { "Idempotency-Key": "cover-mark-1" } });
    assert.equal(again.status, 200);
    assert.equal(await balance(me, card), before + 249_900);
    assert.equal(await api.ro.col("transactions").count({ userId: new ObjectId(me.id), refundOf: new ObjectId(id) }), 1);
    failed(await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03" }), 409, "conflict");

    // Undo: both parts go back.
    const undo = await me.send("DELETE", `/transactions/${id}/return`, undefined, { headers: { "Idempotency-Key": "cover-undo-1" } });
    assert.equal(undo.status, 200, undo.text);
    const t = await get(me, id);
    assert.deepEqual([t.returnedOn, t.refundId, t.warrantyUntil], [null, null, "2027-11-30"]);
    assert.equal(await balance(me, card), before);
    assert.equal(await api.ro.col("transactions").count({ userId: new ObjectId(me.id), refundOf: new ObjectId(id) }), 0);
    failed(await me.send("DELETE", `/transactions/${id}/return`), 409, "conflict");

    // Without a refund (it hasn't come yet).
    assert.equal((await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-01" })).status, 200);
    assert.equal((await get(me, id)).refundId, null);
    assert.equal(await balance(me, card), before);
});

test("Mark returned refuses what it can't be", async () => {
    setClock(DEC3);
    const id = await bought(me, card);
    const other = await api.user("cover-other");
    const theirs = await other.account("Theirs", { startingBalance: 0 });
    failed(await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-11-29" }), 400, "invalid_input", "Returned on can't be before the purchase");
    failed(await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-04" }), 400, "invalid_input", "Returned on can't be after today");
    failed(await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 249_901, account: card } }), 400, "invalid_input", "The refund can't be more than the price");
    failed(await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 0, account: card } }), 400, "invalid_input");
    failed(await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 1, account: theirs } }), 400, "invalid_reference");
    // Never into a person or a holding (verify-2.9.0 X3); the card and bank cases pass elsewhere.
    for (const type of ["person", "investment"]) {
        const target = await me.account(`Refund ${type}`, { type, startingBalance: 0 });
        const r = await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 1, account: target } });
        failed(r, 400, "invalid_input", "A refund can only go back to a bank, cash, wallet or card account");
        assert.equal(r.json.issues[0].path, "refund.account");
        assert.equal(await balance(me, target), 0);
    }
    failed(await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", extra: 1 }), 400, "invalid_input");
    failed(await other.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03" }), 404, "not_found");
    failed(await other.send("DELETE", `/transactions/${id}/return`), 404, "not_found");
    assert.equal((await get(me, id)).returnedOn ?? null, null, "nothing changed");
    const pay = await me.send("POST", "/transactions", { type: "income", amount: 1, account: bank, category: await me.category("income"), title: "Pay" });
    failed(await me.send("POST", `/transactions/${pay.json.data._id}/return`, { returnedOn: "2026-12-03" }), 409, "conflict");
    // A trip's rows are changed from the trip.
    const friend = await me.account("Asha", { type: "person", startingBalance: 0 });
    await tripWithExpense(me, [friend], bank, 100_000, "2026-12-01T06:30:00.000Z");
    const share = (await api.ro.col("transactions").find<{ _id: ObjectId }>({ userId: new ObjectId(me.id), type: "expense", tripExpenseId: { $ne: null } }))[0];
    failed(await me.send("POST", `/transactions/${share._id}/return`, { returnedOn: "2026-12-03" }), 409, "conflict");
    failed(await me.send("PATCH", `/transactions/${share._id}`, { returnBy: "2026-12-07" }), 409, "conflict");
});

test("an edit can't take a returned purchase's price below its refund, nor the refund above the price (verify-2.9.0 X2)", async () => {
    setClock(DEC3);
    const id = await bought(me, card);
    const marked = await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 200_000, account: card } });
    assert.equal(marked.status, 200, marked.text);
    const refundId = marked.json.data.refundId as string;
    const before = await balance(me, card);
    const r = await me.send("PATCH", `/transactions/${id}`, { amount: 199_999 });
    failed(r, 400, "invalid_input", "The price can't be less than its refund");
    assert.equal(r.json.issues[0].path, "amount");
    failed(await me.send("PATCH", `/transactions/${refundId}`, { amount: 249_901 }), 400, "invalid_input", "The refund can't be more than the price");
    assert.deepEqual([(await get(me, id)).amount, (await get(me, refundId)).amount, await balance(me, card)], [249_900, 200_000, before], "nothing changed");
    // Down to the refund, and the refund up to the price, are fine; so is a price edit once not returned.
    assert.equal((await me.send("PATCH", `/transactions/${id}`, { amount: 200_000 })).status, 200);
    assert.equal((await me.send("PATCH", `/transactions/${refundId}`, { amount: 200_000, title: "Refund" })).status, 200);
    assert.equal((await me.send("DELETE", `/transactions/${id}/return`)).status, 200);
    assert.equal((await me.send("PATCH", `/transactions/${id}`, { amount: 1_000 })).status, 200);
});

test("the refund's category is made when the user has none, and a returned purchase can't be converted", async () => {
    setClock(DEC3);
    const u = await api.user("cover-norefunds");
    const acct = await u.account("Bank", { startingBalance: 1_000_000 });
    const mine = (await u.send("GET", "/categories")).json.data.find((c: { name: string }) => c.name === "Refunds");
    assert.ok(mine, "new users get Refunds");
    assert.equal((await u.send("DELETE", `/categories/${mine._id}`)).status, 200);
    const id = await bought(u, acct);
    const r = await u.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-02", refund: { amount: 100_000, account: acct } });
    assert.equal(r.status, 200, r.text);
    const refund = await get(u, r.json.data.refundId);
    assert.notEqual(refund.category, mine._id);
    // A refund on another day lands at noon of that day in the zone.
    assert.equal((refund as unknown as { occurredAt: string }).occurredAt, "2026-12-02T06:30:00.000Z");
    const fund = await u.account("Fund", { type: "investment", startingBalance: 0 });
    failed(await u.send("POST", `/transactions/${id}/convert-to-investment`, { toAccount: fund }), 409, "conflict");
    const bulk = await u.send("POST", "/transactions/convert-to-investment", { transactionIds: [id], toAccount: fund });
    assert.equal(bulk.json.data.converted, 0);
});

test("deleting: the purchase keeps its refund unless asked; deleting the refund keeps Returned", async () => {
    setClock(DEC3);
    const mark = async (id: string) => (await me.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 100_000, account: bank } })).json.data.refundId as string;
    const start = await balance(me, bank);

    const a = await bought(me, bank);
    const ra = await mark(a);
    assert.equal((await me.send("DELETE", `/transactions/${a}`)).status, 200);
    assert.equal((await get(me, ra)).refundOf, null, "the 2.8.9 delete keeps the refund, unlinked");
    assert.equal(await balance(me, bank), start + 100_000);

    const b = await bought(me, bank);
    const rb = await mark(b);
    assert.equal((await me.send("DELETE", `/transactions/${b}?withRefund=1`)).status, 200);
    failed(await me.send("GET", `/transactions/${rb}`), 404, "not_found");
    assert.equal(await balance(me, bank), start + 100_000);

    const c = await bought(me, bank);
    const rc = await mark(c);
    assert.equal((await me.send("DELETE", `/transactions/${rc}`)).status, 200);
    const t = await get(me, c);
    assert.deepEqual([t.returnedOn, t.refundId], ["2026-12-03", null]);
    failed(await me.send("DELETE", `/transactions/${c}?withRefund=2`), 400, "invalid_input");
});

test("GET /cover: Lapsing soon, Covered and Expired, ordered, returned and old ones placed", async () => {
    setClock(DEC3);
    const u = await api.user("cover-list");
    const acct = await u.account("Card", { type: "credit_card", startingBalance: 0 });
    const add = async (title: string, occurredAt: string, dates: Record<string, string>) => {
        const r = await u.send("POST", "/transactions", { type: "expense", amount: 100_000, account: acct, category: await u.category("expense"), title, occurredAt, ...dates });
        assert.equal(r.status, 201, r.text);
        return r.json.data._id as string;
    };
    await add("Noise smartwatch", "2026-11-30T14:10:00.000Z", { returnBy: "2026-12-07", warrantyUntil: "2027-11-30" });
    await add("Mixer grinder", "2025-12-20T06:30:00.000Z", { warrantyUntil: "2026-12-20" });
    await add("Samsung Odyssey Monitor", "2026-10-08T06:30:00.000Z", { returnBy: "2026-10-18", warrantyUntil: "2029-10-08" });
    await add("Wakefit Ergonomic Chair", "2026-09-10T06:30:00.000Z", { warrantyUntil: "2027-09-10" });
    await add("Prestige kettle", "2025-11-01T06:30:00.000Z", { warrantyUntil: "2026-11-01" });
    await add("Old kettle", "2024-11-01T06:30:00.000Z", { warrantyUntil: "2025-11-01" });
    await add("Plain", "2026-11-01T06:30:00.000Z", {});
    const shoes = await add("Puma shoes", "2026-11-15T06:30:00.000Z", { returnBy: "2026-11-25" });
    assert.equal((await u.send("POST", `/transactions/${shoes}/return`, { returnedOn: "2026-11-21", refund: { amount: 100_000, account: acct } })).status, 200);

    const r = await u.send("GET", "/cover");
    assert.equal(r.status, 200, r.text);
    const d = r.json.data;
    const line = (i: { transaction: { title: string }; focus: { kind: string; day: string; daysLeft: number } }) => [i.transaction.title, i.focus.kind, i.focus.day, i.focus.daysLeft];
    assert.equal(d.today, "2026-12-03");
    assert.deepEqual(d.soon.map(line), [["Noise smartwatch", "return", "2026-12-07", 4], ["Mixer grinder", "warranty", "2026-12-20", 17]]);
    assert.deepEqual(d.covered.map(line), [["Wakefit Ergonomic Chair", "warranty", "2027-09-10", 281], ["Samsung Odyssey Monitor", "warranty", "2029-10-08", 1040]]);
    assert.deepEqual(d.expired.map(line), [["Puma shoes", "returned", "2026-11-21", -12], ["Prestige kettle", "warrantyEnded", "2026-11-01", -32]]);
    assert.equal(typeof d.expired[0].transaction.refundId, "string");
    assert.ok(!r.text.includes(u.email) && !("userId" in d.soon[0].transaction));
    // Another user sees none of it.
    const other = await api.user("cover-list-other");
    assert.deepEqual((await other.send("GET", "/cover")).json.data, { today: "2026-12-03", soon: [], covered: [], expired: [] });
});

test("reminders: 2 days before and on the last day of a return, 30 days before a warranty; once each, no amounts", async () => {
    setClock(DEC3);
    const u = await api.user("cover-remind");
    const acct = await u.account("Card", { type: "credit_card", startingBalance: 0 });
    const r = await u.send("POST", "/transactions", { type: "expense", amount: 249_900, account: acct, category: await u.category("expense"), title: "Noise smartwatch", occurredAt: "2026-11-30T14:10:00.000Z", returnBy: "2026-12-07", warrantyUntil: "2027-01-04" });
    const id = r.json.data._id as string;
    const feed = async () => (await api.ro.col("notifications").find<{ type: string; title: string; body: string; dedupeKey: string; link: { screen: string; id: string } }>({ userId: new ObjectId(u.id) }))
        .map((n) => [n.type, n.title, n.body, n.dedupeKey, n.link.screen, n.link.id]).sort();
    resetClock();
    // Fri 4 Dec 18:15 IST: nothing yet. Sat 5 Dec: the 2-day and the 30-day warranty.
    await runReminders(new Date("2026-12-04T12:45:00Z"));
    assert.deepEqual(await feed(), []);
    await runReminders(new Date("2026-12-05T12:45:00Z"));
    await runReminders(new Date("2026-12-05T13:45:00Z"));
    assert.deepEqual(await feed(), [
        ["returnWindow", "Return window closes in 2 days", "Noise smartwatch · return by Mon, 7 Dec.", `cover:${id}:return:2026-12-07:2d`, "transaction", id],
        ["warrantyEnding", "Warranty ends in 30 days", "Noise smartwatch · covered until Mon, 4 Jan. Claim before then if anything's wrong.", `cover:${id}:warranty:2027-01-04:30d`, "transaction", id],
    ].sort());
    // Before 6pm nothing is sent; on the last day, once.
    await runReminders(new Date("2026-12-07T06:30:00Z"));
    assert.equal((await feed()).length, 2);
    await runReminders(new Date("2026-12-07T12:45:00Z"));
    await runReminders(new Date("2026-12-07T14:45:00Z"));
    const all = await feed();
    assert.equal(all.length, 3);
    assert.ok(all.some((n) => n[1] === "Last day to return Noise smartwatch" && n[2] === "The return window closes today."));
    assert.ok(all.every((n) => !String(n[1]).includes("₹") && !String(n[2]).includes("₹")), "no amounts");

    // The 2.8.8 and 2.8.9 apps have no look for the new kinds: their feed gets a bill reminder's.
    setClock("2026-12-07T15:00:00Z");
    const types = async (version?: string) => ((await u.send("GET", "/notifications", undefined, version ? { headers: { "X-App-Version": version } } : undefined)).json.data.items as { type: string }[]).map((n) => n.type).sort();
    assert.deepEqual(await types("2.8.9"), ["billReminder", "billReminder", "billReminder"]);
    assert.deepEqual(await types("2.8.8"), ["billReminder", "billReminder", "billReminder"]);
    assert.deepEqual(await types(), ["billReminder", "billReminder", "billReminder"]);
    assert.deepEqual(await types("2.9.0"), ["returnWindow", "returnWindow", "warrantyEnding"]);
    assert.deepEqual(await types("2.10.1"), ["returnWindow", "returnWindow", "warrantyEnding"]);
    const firstId = (await u.send("GET", "/notifications", undefined, { headers: { "X-App-Version": "2.9.0" } })).json.data.items[0]._id;
    assert.equal((await u.send("PATCH", `/notifications/${firstId}/read`, {}, { headers: { "X-App-Version": "2.8.9" } })).json.data.notification.type, "billReminder");
    resetClock();

    // Returned purchases and the switch turned off get none.
    const v = await api.user("cover-remind-off");
    setClock(DEC3);
    const vAcct = await v.account("Card", { type: "credit_card", startingBalance: 0 });
    const w = await v.send("POST", "/transactions", { type: "expense", amount: 1_000, account: vAcct, category: await v.category("expense"), title: "Kettle", occurredAt: "2026-11-30T14:10:00.000Z", returnBy: "2026-12-07" });
    const x = await v.send("POST", "/transactions", { type: "expense", amount: 1_000, account: vAcct, category: await v.category("expense"), title: "Toaster", occurredAt: "2026-11-30T14:10:00.000Z", returnBy: "2026-12-07" });
    assert.equal((await v.send("POST", `/transactions/${w.json.data._id}/return`, { returnedOn: "2026-12-03" })).status, 200);
    resetClock();
    await runReminders(new Date("2026-12-05T12:45:00Z"));
    const vFeed = await api.ro.col("notifications").find<{ title: string }>({ userId: new ObjectId(v.id) });
    assert.deepEqual(vFeed.map((n) => n.title), ["Return window closes in 2 days"], "only the one not returned");
    void x;
    setClock(DEC3);
    assert.equal((await v.send("PATCH", "/users/me", { prefs: { notifications: { cover: false } } })).status, 200);
    resetClock();
    await runReminders(new Date("2026-12-07T12:45:00Z"));
    assert.equal((await api.ro.col("notifications").count({ userId: new ObjectId(v.id) })), 1);
});

test("Los Angeles: the last-day reminder follows the user's own day", async () => {
    setClock(DEC3);
    const u = await api.user("cover-remind-la");
    assert.equal((await u.send("PATCH", "/users/me", { prefs: { timeZone: "America/Los_Angeles" } })).status, 200);
    const acct = await u.account("Card", { type: "credit_card", startingBalance: 0 });
    assert.equal((await u.send("POST", "/transactions", { type: "expense", amount: 1_000, account: acct, category: await u.category("expense"), title: "Lamp", occurredAt: "2026-11-25T18:00:00.000Z", returnBy: "2026-11-30" })).status, 201);
    resetClock();
    // 1 Dec 02:44 UTC is 30 Nov 18:44 in Los Angeles: the last day there.
    await runReminders(new Date("2026-12-01T02:44:00Z"));
    assert.deepEqual((await api.ro.col("notifications").find<{ title: string }>({ userId: new ObjectId(u.id) })).map((n) => n.title), ["Last day to return Lamp"]);
});

test("backup carries the dates and both links; restore brings them back", async () => {
    setClock(DEC3);
    const u = await api.user("cover-backup");
    const acct = await u.account("Bank", { startingBalance: 1_000_000 });
    const id = await bought(u, acct, { returnBy: "2026-12-07", warrantyUntil: "2027-11-30" });
    const refundId = (await u.send("POST", `/transactions/${id}/return`, { returnedOn: "2026-12-03", refund: { amount: 1_000, account: acct } })).json.data.refundId;
    const backup = (await u.send("GET", "/backup")).json.data;
    const p = backup.transactions.find((t: { _id: string }) => t._id === id);
    assert.deepEqual([p.returnBy, p.warrantyUntil, p.returnedOn, p.refundId], ["2026-12-07", "2027-11-30", "2026-12-03", refundId]);
    assert.equal((await u.send("DELETE", `/transactions/${id}/return`)).status, 200);
    assert.equal((await u.send("POST", "/backup/restore", { ...backup, confirm: true })).status, 200);
    const t = await get(u, id);
    assert.deepEqual([t.returnedOn, t.refundId], ["2026-12-03", refundId]);
    assert.equal((await get(u, refundId)).refundOf, id);
    // A refund naming another user's transaction is refused.
    const other = await api.user("cover-backup-other");
    const otherAcct = await other.account("Bank", { startingBalance: 0 });
    const theirs = await bought(other, otherAcct);
    const foreign = { ...backup, transactions: backup.transactions.map((x: { _id: string }) => (x._id === refundId ? { ...x, refundOf: theirs } : x)), confirm: true };
    failed(await u.send("POST", "/backup/restore", foreign), 400, "invalid_reference");
});
