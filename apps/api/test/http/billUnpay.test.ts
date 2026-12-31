import { after, afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import Bill from "../../src/models/Bill";
import { useTestApi } from "../harness";
import { resetClock, setClock } from "./readHelpers";

// DELETE /transactions/:id on a payment Pay tagged puts its bill back (gaps row 336): the bills
// list and Review then read that occurrence as unpaid. Dates are in the past: the harness's
// token lives a week from the real clock.

const api = useTestApi();
afterEach(resetClock);
after(resetClock);

type Bill = { _id: string; status: string; dueDay: string; lastPaidAt: string | null; settled: boolean };

const setUp = async (tag: string) => {
    const u = await api.user(tag);
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    const category = await u.category("expense");
    const bill = async (body: Record<string, unknown>) => {
        const r = await u.send("POST", "/bills", { account: bank, category, reminderDays: 3, ...body });
        assert.equal(r.status, 201, r.text);
        return r.json.data._id as string;
    };
    const pay = async (id: string, at: string) => {
        setClock(at);
        const r = await u.send("POST", `/bills/${id}/pay`, { account: bank });
        assert.equal(r.status, 200, r.text);
        const rows = await api.ro.col("transactions").find<{ _id: unknown; occurredAt: Date }>({ userId: new ObjectId(u.id), billId: new ObjectId(id) });
        return String(rows.sort((a, b) => +b.occurredAt - +a.occurredAt)[0]._id);
    };
    const remove = async (txnId: string, at: string) => {
        setClock(at);
        const r = await u.send("DELETE", `/transactions/${txnId}`);
        assert.equal(r.status, 200, r.text);
    };
    const billOf = async (id: string, at: string) => {
        setClock(at);
        return ((await u.send("GET", "/bills")).json.data as Bill[]).find((b) => b._id === id);
    };
    const stored = async (id: string) => (await api.ro.col("bills").find<{ status: string; dueDay: string; settledDue: string | null; lastPaidAt: Date | null }>({ _id: new ObjectId(id) }))[0];
    const review = async (at: string, offset: number) => {
        setClock(at);
        const r = await u.send("GET", `/reviews?period=month&offset=${offset}`);
        assert.equal(r.status, 200, r.text);
        return r.json.data.bills;
    };
    return { u, bank, bill, pay, remove, billOf, stored, review };
};

test("a one-off's only payment deleted: the bill is pending again, and Review reads it due and unpaid (gaps row 336)", async () => {
    const t = await setUp("unpay-oneoff");
    setClock("2026-03-01T06:30:00Z");
    const fee = await t.bill({ name: "Fee", amount: 10_000, dueDate: "2026-03-10", recurring: false });
    const payment = await t.pay(fee, "2026-03-12T06:30:00Z");
    await t.remove(payment, "2026-03-14T06:30:00Z");

    const s = await t.stored(fee);
    assert.deepEqual([s.status, s.dueDay, s.lastPaidAt], ["pending", "2026-03-10", null]);
    const listed = await t.billOf(fee, "2026-03-14T06:30:00Z");
    assert.deepEqual([listed?.status, listed?.settled], ["overdue", false]);
    assert.deepEqual(await t.review("2026-04-15T06:30:00Z", -1), { paidCount: 0, dueCount: 1, late: [] }, "March");
    // Payable again, and paid late this time.
    await t.pay(fee, "2026-03-20T06:30:00Z");
    assert.deepEqual(await t.review("2026-04-15T06:30:00Z", -1), { paidCount: 1, dueCount: 1, late: [{ name: "Fee", daysLate: 10 }] }, "March, paid again");
});

test("a recurring bill's latest payment deleted: the due day goes back to that occurrence (gaps row 336)", async () => {
    const t = await setUp("unpay-latest");
    setClock("2026-02-20T06:30:00Z");
    const gym = await t.bill({ name: "Gym", amount: 150_000, dueDate: "2026-03-05", recurring: true, frequency: "monthly" });
    const march = await t.pay(gym, "2026-03-05T06:30:00Z");
    const april = await t.pay(gym, "2026-04-04T06:30:00Z");
    assert.equal((await t.stored(gym)).dueDay, "2026-05-05");
    await t.remove(april, "2026-04-06T06:30:00Z");

    const s = await t.stored(gym);
    assert.deepEqual([s.dueDay, s.settledDue, s.lastPaidAt?.toISOString()], ["2026-04-05", "2026-03-05", "2026-03-05T06:30:00.000Z"]);
    const listed = await t.billOf(gym, "2026-04-06T06:30:00Z");
    assert.deepEqual([listed?.status, listed?.dueDay], ["overdue", "2026-04-05"]);
    assert.deepEqual(await t.review("2026-05-15T06:30:00Z", -1), { paidCount: 0, dueCount: 1, late: [] }, "April: due on the 5th, unpaid");
    assert.deepEqual(await t.review("2026-05-15T06:30:00Z", -2), { paidCount: 1, dueCount: 1, late: [] }, "March: untouched");

    // The other one too: nothing left, nothing settled before 5 March.
    await t.remove(march, "2026-04-07T06:30:00Z");
    const none = await t.stored(gym);
    assert.deepEqual([none.dueDay, none.settledDue, none.lastPaidAt], ["2026-03-05", null, null]);
});

test("a recurring bill's older payment deleted: the due day stays, lastPaidAt is the payment left (gaps row 336)", async () => {
    const t = await setUp("unpay-older");
    setClock("2026-02-20T06:30:00Z");
    const gym = await t.bill({ name: "Gym", amount: 150_000, dueDate: "2026-03-05", recurring: true, frequency: "monthly" });
    const march = await t.pay(gym, "2026-03-05T06:30:00Z");
    await t.pay(gym, "2026-04-04T06:30:00Z");
    await t.remove(march, "2026-04-06T06:30:00Z");

    const s = await t.stored(gym);
    assert.deepEqual([s.dueDay, s.settledDue, s.lastPaidAt?.toISOString()], ["2026-05-05", "2026-04-05", "2026-04-04T06:30:00.000Z"]);
    assert.deepEqual(await t.review("2026-05-15T06:30:00Z", -1), { paidCount: 1, dueCount: 1, late: [] }, "April: still paid");
    // March's occurrence has no record left, as before: neither paid nor due.
    assert.deepEqual(await t.review("2026-05-15T06:30:00Z", -2), { paidCount: 0, dueCount: 0, late: [] }, "March");
});

test("deleting a bill payment: a skip after it, a converted payment, a deleted bill, an untagged row and another user's bill (gaps row 336)", async () => {
    const t = await setUp("unpay-nearby");
    setClock("2026-02-20T06:30:00Z");

    // Paid for March, then April skipped: the payment no longer settled the latest occurrence.
    const club = await t.bill({ name: "Club", amount: 80_000, dueDate: "2026-03-15", recurring: true, frequency: "monthly" });
    const clubPaid = await t.pay(club, "2026-03-15T06:30:00Z");
    setClock("2026-04-10T06:30:00Z");
    assert.equal((await t.u.send("POST", `/bills/${club}/skip`)).status, 200);
    await t.remove(clubPaid, "2026-04-11T06:30:00Z");
    const c = await t.stored(club);
    assert.deepEqual([c.dueDay, c.settledDue, c.lastPaidAt], ["2026-05-15", "2026-04-15", null]);

    // A payment converted to an investment contribution still names its bill.
    const holding = await t.u.account("Fund", { type: "investment", startingBalance: 0 });
    const fee = await t.bill({ name: "Fee", amount: 10_000, dueDate: "2026-04-20", recurring: false });
    const feePaid = await t.pay(fee, "2026-04-20T06:30:00Z");
    assert.equal((await t.u.send("POST", `/transactions/${feePaid}/convert-to-investment`, { toAccount: holding })).status, 200);
    await t.remove(feePaid, "2026-04-21T06:30:00Z");
    assert.equal((await t.stored(fee)).status, "pending");

    // The bill deleted first: the payment still deletes.
    const gone = await t.bill({ name: "Gone", amount: 10_000, dueDate: "2026-04-22", recurring: false });
    const gonePaid = await t.pay(gone, "2026-04-22T06:30:00Z");
    setClock("2026-04-23T06:30:00Z");
    assert.equal((await t.u.send("DELETE", `/bills/${gone}`)).status, 200);
    await t.remove(gonePaid, "2026-04-23T06:30:00Z");

    // A row with no tag (paid before the tag existed) changes nothing.
    const old = await t.bill({ name: "Old", amount: 10_000, dueDate: "2026-04-24", recurring: false });
    const oldPaid = await t.pay(old, "2026-04-24T06:30:00Z");
    await api.db().collection("transactions").updateOne({ _id: new ObjectId(oldPaid) }, { $unset: { billId: 1, billDueDay: 1 } });
    await t.remove(oldPaid, "2026-04-25T06:30:00Z");
    assert.equal((await t.stored(old)).status, "paid");

    // A row naming another user's bill (as restored data could) leaves that bill alone.
    const other = await setUp("unpay-other");
    setClock("2026-04-01T06:30:00Z");
    const theirs = await other.bill({ name: "Theirs", amount: 10_000, dueDate: "2026-04-26", recurring: false });
    await other.pay(theirs, "2026-04-26T06:30:00Z");
    const mine = await t.bill({ name: "Mine", amount: 10_000, dueDate: "2026-04-26", recurring: false });
    const minePaid = await t.pay(mine, "2026-04-26T07:30:00Z");
    await api.db().collection("transactions").updateOne({ _id: new ObjectId(minePaid) }, { $set: { billId: new ObjectId(theirs) } });
    await t.remove(minePaid, "2026-04-27T06:30:00Z");
    assert.equal((await other.stored(theirs)).status, "paid");
});

test("the bill's write is part of the delete: a failure after it leaves the payment, the balance and the bill as they were (gaps row 336)", async (t) => {
    const s = await setUp("unpay-atomic");
    setClock("2026-03-01T06:30:00Z");
    const fee = await s.bill({ name: "Fee", amount: 10_000, dueDate: "2026-03-10", recurring: false });
    const payment = await s.pay(fee, "2026-03-10T06:30:00Z");
    const balance = async () => ((await s.u.send("GET", "/accounts")).json.data as { _id: string; balance: number }[]).find((a) => a._id === s.bank)!.balance;
    const before = { balance: await balance(), bill: await s.stored(fee) };

    const updateOne = Bill.updateOne.bind(Bill);
    let wrote: unknown = null;
    t.mock.method(Bill, "updateOne", async (...a: Parameters<typeof Bill.updateOne>) => {
        wrote = await updateOne(...a);
        throw new Error("a failure after the bill's write");
    });
    setClock("2026-03-11T06:30:00Z");
    const r = await s.u.send("DELETE", `/transactions/${payment}`);
    t.mock.restoreAll();
    assert.equal(r.status, 500, r.text);
    assert.equal((wrote as { modifiedCount?: number } | null)?.modifiedCount, 1, "the write ran and matched");

    assert.equal((await api.ro.col("transactions").find({ _id: new ObjectId(payment) })).length, 1, "the payment is still there");
    assert.equal(await balance(), before.balance);
    assert.deepEqual(await s.stored(fee), before.bill);
});
