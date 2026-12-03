import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { billState, daysLate, dueDayFields, stepDueDay, withBillDays, type BillStateInput } from "./billService";

const ZONE = "Asia/Kolkata";

describe("stepDueDay (gaps row 229)", () => {
    it("keeps a monthly bill on its anchor day through short months", () => {
        const days: string[] = ["2027-01-31"];
        for (let i = 0; i < 5; i++) days.push(stepDueDay(days[days.length - 1], 31, "monthly"));
        assert.deepEqual(days, ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30"]);
        assert.equal(stepDueDay("2028-01-30", 30, "monthly"), "2028-02-29");
        assert.equal(stepDueDay("2028-02-29", 30, "monthly"), "2028-03-30");
        assert.equal(stepDueDay("2026-12-31", 31, "monthly"), "2027-01-31", "over the year end");
        assert.equal(stepDueDay("2026-12-31", 31, "monthly", 2), "2027-02-28");
    });

    it("keeps a yearly bill on 29 Feb in leap years", () => {
        assert.equal(stepDueDay("2028-02-29", 29, "yearly"), "2029-02-28");
        assert.equal(stepDueDay("2029-02-28", 29, "yearly", 3), "2032-02-29");
    });

    it("an older bill gets its anchor from today's due day: one already at the 28th stays there", () => {
        const legacy = withBillDays({ dueDate: new Date("2027-02-27T18:30:00Z") }, ZONE);
        assert.deepEqual([legacy.dueDay, legacy.anchorDay], ["2027-02-28", 28]);
        assert.equal(stepDueDay(legacy.dueDay, legacy.anchorDay, "monthly"), "2027-03-28");
        // A day the user picks is a new anchor.
        assert.deepEqual(dueDayFields("2027-01-31", ZONE), { dueDay: "2027-01-31", anchorDay: 31, dueDate: new Date("2027-01-30T18:30:00Z"), dueDayAt: new Date("2027-01-30T18:30:00Z") });
    });

    it("reads a stored day the same in every zone while its due date is the one written with it, and an older instant in the zone it is read in", () => {
        const at = new Date("2026-11-30T18:30:00Z");
        for (const [zone, midnight] of [["Asia/Kolkata", "2026-11-30T18:30:00.000Z"], ["Europe/London", "2026-12-01T00:00:00.000Z"], ["America/Los_Angeles", "2026-12-01T08:00:00.000Z"], ["Pacific/Auckland", "2026-11-30T11:00:00.000Z"], ["Pacific/Kiritimati", "2026-11-30T10:00:00.000Z"]] as const) {
            const b = withBillDays({ dueDate: at, dueDay: "2026-12-01", dueDayAt: at, anchorDay: 1 }, zone);
            assert.deepEqual([b.dueDay, b.dueDate.toISOString(), "dueDayAt" in b], ["2026-12-01", midnight, false], zone);
        }
        assert.equal(withBillDays({ dueDate: at }, "Europe/London").dueDay, "2026-11-30");
        // A 2.8.9 record has no `dueDayAt`: its day holds while the due date is its midnight here.
        assert.equal(withBillDays({ dueDate: at, dueDay: "2026-12-01" }, "Asia/Kolkata").dueDay, "2026-12-01");
        assert.equal(withBillDays({ dueDate: at, dueDay: "2026-12-01" }, "Europe/London").dueDay, "2026-11-30");
    });

    it("reads the due date when an older API moved it after the day was written (gaps row 240)", () => {
        const at = new Date("2026-12-30T18:30:00Z");
        // 2.8.8 paid the 31 Dec occurrence: due date 31 Jan, day and settledDue left behind.
        const paid = withBillDays({ dueDate: new Date("2027-01-30T18:30:00Z"), dueDay: "2026-12-31", dueDayAt: at, anchorDay: 31, settledDue: "2026-11-30", recurring: true, frequency: "monthly" as const }, ZONE);
        assert.deepEqual([paid.dueDay, paid.anchorDay, "settledDue" in paid], ["2027-01-31", 31, false]);
        // 2.8.8 stepped 31 Jan to 28 Feb: still the anchor, clamped.
        assert.equal(withBillDays({ dueDate: new Date("2027-02-27T18:30:00Z"), dueDay: "2027-01-31", dueDayAt: new Date("2027-01-30T18:30:00Z"), anchorDay: 31 }, ZONE).anchorDay, 31);
        // 2.8.8 edited the day to the 15th: a new anchor.
        assert.equal(withBillDays({ dueDate: new Date("2027-01-14T18:30:00Z"), dueDay: "2027-01-31", dueDayAt: new Date("2027-01-30T18:30:00Z"), anchorDay: 31 }, ZONE).anchorDay, 15);
        // Untouched since: the day and settledDue hold.
        const kept = withBillDays({ dueDate: at, dueDay: "2026-12-31", dueDayAt: at, anchorDay: 31, settledDue: "2026-11-30" }, ZONE);
        assert.deepEqual([kept.dueDay, kept.settledDue], ["2026-12-31", "2026-11-30"]);
    });
});

describe("daysLate", () => {
    it("is 0 for a bill paid exactly on its due date", () => {
        assert.equal(daysLate(new Date("2026-08-15T00:00:00Z"), new Date("2026-08-15T12:00:00Z"), ZONE), 0);
    });

    it("is positive for a bill paid after its due date", () => {
        assert.equal(daysLate(new Date("2026-08-15T00:00:00Z"), new Date("2026-08-18T00:00:00Z"), ZONE), 3);
    });

    it("is negative (or zero) for a bill paid before its due date", () => {
        assert.ok(daysLate(new Date("2026-08-15T00:00:00Z"), new Date("2026-08-10T00:00:00Z"), ZONE) < 0);
    });
});

describe("billState", () => {
    const now = new Date("2026-11-22T06:00:00Z");
    const bill = (b: Partial<BillStateInput>): BillStateInput => ({ dueDate: now, lastPaidAt: null, status: "pending", recurring: false, ...b });
    const pick = (s: { settled: boolean; status: string }) => ({ settled: s.settled, status: s.status });

    it("a one-off paid last month is settled, not overdue (gaps row 9), and drops off the list", () => {
        const s = billState(bill({ dueDate: new Date("2026-10-10T00:00:00Z"), lastPaidAt: new Date("2026-10-09T00:00:00Z"), status: "paid" }), now, ZONE);
        assert.deepEqual(s, { settled: true, status: "paid", daysUntilDue: -43, listed: false, paused: false });
    });

    it("a SIP paused when its holding was archived is listed but never late (gaps row 6)", () => {
        const s = billState(bill({ recurring: true, frequency: "monthly", dueDate: new Date("2026-09-11T18:30:00Z"), pausedAt: new Date("2026-11-01T00:00:00Z") }), now, ZONE);
        assert.deepEqual([s.paused, s.settled, s.status, s.listed], [true, true, "pending", true]);
    });

    it("a one-off paid this month is listed as paid", () => {
        const s = billState(bill({ dueDate: new Date("2026-11-30T00:00:00Z"), lastPaidAt: new Date("2026-11-20T00:00:00Z"), status: "paid" }), now, ZONE);
        assert.equal(s.status, "paid");
        assert.equal(s.listed, true);
    });

    it("a recurring bill three months behind and paid once this month stays overdue (gaps row 10)", () => {
        // Due 12 Sept, paid once in November: the due date rolled to 12 Oct, still in the past.
        const s = billState(bill({ recurring: true, frequency: "monthly", dueDate: new Date("2026-10-11T18:30:00Z"), lastPaidAt: new Date("2026-11-21T00:00:00Z") }), now, ZONE);
        assert.equal(s.settled, false);
        assert.equal(s.status, "overdue");
        assert.equal(s.daysUntilDue, -41);
    });

    it("a recurring bill paid this month, due next month, is settled and paid", () => {
        const s = billState(bill({ recurring: true, frequency: "monthly", dueDate: new Date("2026-12-11T18:30:00Z"), lastPaidAt: new Date("2026-11-12T00:00:00Z") }), now, ZONE);
        assert.deepEqual([s.settled, s.status], [true, "paid"]);
    });

    it("a recurring bill skipped (or paid early) into a future month is settled but reads pending", () => {
        const s = billState(bill({ recurring: true, frequency: "monthly", dueDate: new Date("2026-12-11T18:30:00Z"), lastPaidAt: new Date("2026-10-12T00:00:00Z") }), now, ZONE);
        assert.deepEqual([s.settled, s.status], [true, "pending"]);
    });

    it("a recurring bill due later this month is pending, and due earlier this month overdue", () => {
        assert.deepEqual(billState(bill({ recurring: true, frequency: "monthly", dueDate: new Date("2026-11-27T18:30:00Z") }), now, ZONE).status, "pending");
        assert.deepEqual(billState(bill({ recurring: true, frequency: "monthly", dueDate: new Date("2026-11-04T18:30:00Z"), lastPaidAt: new Date("2026-11-03T00:00:00Z") }), now, ZONE).status, "overdue");
    });

    it("a bill due early next month is payable from the day it falls inside the reminder lead (gaps row 230)", () => {
        // 23:00 on the last day of the month, in each zone: due on the 2nd is 2 days away.
        for (const [zone, at, due] of [
            ["Asia/Kolkata", "2026-11-30T17:30:00Z", "2026-12-01T18:30:00Z"],
            ["Europe/London", "2027-02-28T23:00:00Z", "2027-03-02T00:00:00Z"],
            ["America/Los_Angeles", "2027-01-01T07:00:00Z", "2027-01-02T08:00:00Z"],
            ["Pacific/Auckland", "2026-12-31T10:00:00Z", "2027-01-01T11:00:00Z"],
            ["Pacific/Kiritimati", "2027-01-31T09:00:00Z", "2027-02-01T10:00:00Z"],
        ] as const) {
            const now = new Date(at);
            // Paid last on the 1st of this month (2.8.8 data: no settledDue).
            const b = bill({ recurring: true, frequency: "monthly", dueDate: new Date(due), lastPaidAt: new Date(new Date(at).getTime() - 25 * 86_400_000), reminderDays: 3 });
            const s = billState(b, now, zone);
            assert.equal(s.settled, false, `${zone}: inside the lead, payable`);
            assert.equal(s.status, "pending");
            assert.equal(billState({ ...b, reminderDays: 0 }, now, zone).settled, true, `${zone}: no lead, not yet`);
            // Created from 2.8.9 and never paid: payable whatever the lead.
            assert.equal(billState({ ...b, reminderDays: 0, settledDue: null }, now, zone).settled, false, zone);
        }
    });

    it("paying early settles that occurrence: the next one waits, through its own month, until inside the lead", () => {
        // Paid on 30 Nov for 3 Dec; now due 3 Jan.
        const b = bill({ recurring: true, frequency: "monthly", dueDate: new Date("2027-01-02T18:30:00Z"), settledDue: "2026-12-03", lastPaidAt: new Date("2026-11-30T12:00:00Z") });
        assert.deepEqual(Object.values(pick(billState(b, new Date("2026-11-30T13:00:00Z"), ZONE))), [true, "paid"]);
        assert.deepEqual(Object.values(pick(billState(b, new Date("2026-12-15T06:30:00Z"), ZONE))), [true, "pending"]);
        assert.deepEqual(Object.values(pick(billState(b, new Date("2026-12-31T06:30:00Z"), ZONE, 3))), [false, "pending"]);
        assert.deepEqual(Object.values(pick(billState(b, new Date("2026-12-28T06:30:00Z"), ZONE, 7))), [false, "pending"], "the account's lead when the bill has none");
        // Skipped for this month: settled the same way.
        const skipped = bill({ recurring: true, frequency: "monthly", dueDate: new Date("2026-12-14T18:30:00Z"), settledDue: "2026-11-15" });
        assert.equal(billState(skipped, now, ZONE).settled, true);
    });

    it("a yearly bill compares years", () => {
        assert.equal(billState(bill({ recurring: true, frequency: "yearly", dueDate: new Date("2027-01-04T18:30:00Z") }), now, ZONE).settled, true);
        assert.equal(billState(bill({ recurring: true, frequency: "yearly", dueDate: new Date("2026-03-04T18:30:00Z") }), now, ZONE).status, "overdue");
    });
});
