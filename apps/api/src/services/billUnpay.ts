import mongoose, { type ClientSession } from "mongoose";
import Bill from "../models/Bill";
import Transaction from "../models/Transaction";
import { billDays, stepDueDay, withBillDays } from "./billService";

type PaymentLeft = { occurredAt: Date; billDueDay?: string | null };
type Unpaid = { lastPaidAt: Date | null; status?: "pending"; dueDay?: string; settledDue?: string | null };
type BillRead = { recurring: boolean; status: "pending" | "paid"; dueDay: string; anchorDay: number; frequency?: "monthly" | "yearly"; settledDue?: string | null };

/**
 * What deleting a payment Pay tagged changes on its bill (gaps row 336): the bill reads as if
 * that Pay never happened. A one-off with no tagged payment left goes back to pending. A
 * recurring bill goes back to the deleted payment's occurrence only when that was the last one
 * settled and nothing moved the bill since; deleting an older payment leaves the due day. The
 * occurrence before it counts as settled only when a payment left names it: a skip leaves no
 * record. `lastPaidAt` is the latest payment left, or null. Pure.
 */
export const unpaidFields = (bill: BillRead, deletedDueDay: string, left: PaymentLeft[]): Unpaid => {
    const lastPaidAt = left.reduce<Date | null>((at, p) => (!at || p.occurredAt > at ? p.occurredAt : at), null);
    if (!bill.recurring) return left.length === 0 && bill.status === "paid" ? { status: "pending", lastPaidAt } : { lastPaidAt };
    const latest = bill.settledDue === deletedDueDay && bill.dueDay === stepDueDay(deletedDueDay, bill.anchorDay, bill.frequency);
    if (!latest) return { lastPaidAt };
    const before = stepDueDay(deletedDueDay, bill.anchorDay, bill.frequency, -1);
    return { dueDay: deletedDueDay, settledDue: left.some((p) => p.billDueDay === before) ? before : null, lastPaidAt };
};

/** Puts a deleted payment's bill back (unpaidFields), in the delete's own transaction. A bill
 *  that is gone, or another user's, is left alone. */
export const unpayBill = async (
    userId: string,
    payment: { billId?: mongoose.Types.ObjectId | null; billDueDay?: string | null },
    zone: string,
    session: ClientSession,
): Promise<void> => {
    if (!payment.billId || !payment.billDueDay) return;
    const stored = await Bill.findOne({ _id: payment.billId, userId }).session(session).lean();
    if (!stored) return;
    const left = await Transaction.find({ userId, billId: payment.billId }).select("occurredAt billDueDay").session(session).lean();
    const { dueDay, ...set } = unpaidFields(withBillDays(stored, zone), payment.billDueDay, left);
    const days = dueDay ? billDays(dueDay, zone) : {};
    await Bill.updateOne({ _id: stored._id, userId, dueDate: stored.dueDate }, { $set: { ...set, ...days } }, { session });
};
