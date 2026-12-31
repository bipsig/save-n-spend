import mongoose from "mongoose";
import Bill from "../models/Bill";
import Transaction from "../models/Transaction";
import { daysLate, stepDueDay, withBillDays } from "./billService";
import { dayKeyInZone } from "../utils/timezone";
import { dayStart } from "../utils/calendarDays";

export type BillsInPeriod = {
    paidCount: number;
    dueCount: number;
    /** Per bill, the payment in the period that came the most days after the day it settled. */
    late: { name: string; daysLate: number; paidAt: Date }[];
};

/**
 * Bills paid, due and paid late in a period (gaps row 44), for Review's bills card and its
 * timeline alike. A payment counts in the period it was made, through the bill and due day Pay
 * tags it with, so a later payment can't take it out of a closed period. A bill with no tagged
 * payment in the period still counts as paid when its `lastPaidAt` falls in it, which is how
 * payments made before the tag read. Only a bill with no tagged payment at all reads that way:
 * an edit that moves a tagged payment's date never moves `lastPaidAt` (gaps row 334). A payment
 * made before the period, for an occurrence due in it (Pay opens inside the reminder lead),
 * counts as paid in both (gaps row 330). One made after the period doesn't: that period closed
 * with the occurrence unpaid.
 *
 * Due: a one-off on the day it names; a recurring bill on each occurrence a payment settled,
 * and on its current due day and every step after it (an unpaid occurrence stays due). A
 * skipped occurrence has no record, so it isn't due.
 */
export const billsInPeriod = async (oid: mongoose.Types.ObjectId, zone: string, start: Date, end: Date): Promise<BillsInPeriod> => {
    const [firstDay, endDay] = [dayKeyInZone(start, zone), dayKeyInZone(end, zone)];
    const inPeriod = (day: string) => day >= firstDay && day < endDay;
    const [stored, payments, taggedBills] = await Promise.all([
        Bill.find({ userId: oid }).select("name dueDate dueDay dueDayAt anchorDay lastPaidAt recurring frequency pausedAt").lean(),
        Transaction.find({
            userId: oid,
            billId: { $type: "objectId" },
            $or: [{ occurredAt: { $gte: start, $lt: end } }, { billDueDay: { $gte: firstDay, $lt: endDay } }],
        }).select("billId billDueDay occurredAt").lean(),
        Transaction.distinct("billId", { userId: oid, billId: { $type: "objectId" } }),
    ]);
    const everTagged = new Set(taggedBills.map(String));
    const paidIn = new Map<string, { dueDay: string; at: Date }[]>();
    const settledIn = new Set<string>();
    const paidAhead = new Set<string>();
    for (const p of payments) {
        if (!p.billDueDay) continue;
        const id = String(p.billId);
        if (p.occurredAt >= start && p.occurredAt < end) paidIn.set(id, [...(paidIn.get(id) ?? []), { dueDay: p.billDueDay, at: p.occurredAt }]);
        if (inPeriod(p.billDueDay)) settledIn.add(id);
        if (inPeriod(p.billDueDay) && p.occurredAt < start) paidAhead.add(id);
    }

    let paidCount = 0;
    let dueCount = 0;
    const late: BillsInPeriod["late"] = [];
    for (const b of stored.map((bill) => withBillDays(bill, zone))) {
        const id = String(b._id);
        const tagged = paidIn.get(id);
        const paidByDate = !everTagged.has(id) && !!b.lastPaidAt && b.lastPaidAt >= start && b.lastPaidAt < end;
        if (tagged || paidByDate || paidAhead.has(id)) paidCount += 1;

        const lateness = tagged
            ? tagged.map((p) => ({ by: daysLate(dayStart(p.dueDay, zone), p.at, zone), at: p.at }))
            : paidByDate && !b.recurring ? [{ by: daysLate(b.dueDate, b.lastPaidAt as Date, zone), at: b.lastPaidAt as Date }] : [];
        const worst = lateness.reduce<{ by: number; at: Date } | null>((w, x) => (x.by > (w?.by ?? 0) ? x : w), null);
        if (worst) late.push({ name: b.name, daysLate: worst.by, paidAt: worst.at });

        if (!b.recurring) {
            if (inPeriod(b.dueDay)) dueCount += 1;
            continue;
        }
        let due = settledIn.has(id);
        // Capped: a monthly bill a century overdue is 1,200 steps.
        for (let k = 0, day = b.dueDay; !due && !b.pausedAt && day < endDay && k < 1200; day = stepDueDay(b.dueDay, b.anchorDay, b.frequency, ++k)) {
            due = inPeriod(day);
        }
        if (due) dueCount += 1;
    }
    return { paidCount, dueCount, late };
};
