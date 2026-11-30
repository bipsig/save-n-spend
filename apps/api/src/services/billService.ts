import { partsInZone, startOfDayInZone } from "../utils/timezone";
import { dayStart, storedDay, writtenDay } from "../utils/calendarDays";
import type { IBill } from "../models/Bill";

// A bill's whole life is described in calendar terms — due on the 12th, monthly, overdue since
// yesterday — so every comparison here is made in the user's zone. In UTC, a bill due on the 1st
// reads as overdue for the first five and a half hours of the day in India.
//
// Shared by the bills screen and the reminder job, which must agree: "due in 2 days" on the list
// and overdue on the lock screen is a bug the user can see from both sides.

type Frequency = "monthly" | "yearly" | undefined;

/** The reminder lead when neither the bill nor the user set one, as the reminder job uses. */
export const DEFAULT_BILL_LEAD = 3;

const daysIn = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * The due day `n` periods after `dueDay`, on the bill's anchor day clamped to the month's
 * length. Stepped from the anchor, never from a clamped day: a bill on the 31st is due
 * 28 Feb, then 31 Mar (gaps row 229).
 */
export const stepDueDay = (dueDay: string, anchorDay: number, frequency: Frequency, n = 1): string => {
    const [y, m] = dueDay.split("-").map(Number);
    const total = y * 12 + (m - 1) + (frequency === "yearly" ? 12 * n : n);
    const year = Math.floor(total / 12);
    const month = (total % 12) + 1;
    const day = Math.min(anchorDay, daysIn(year, month));
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

type StoredBillDays = { dueDate: Date; dueDay?: string | null; anchorDay?: number | null };

/**
 * A bill as read: its due day (stored, or the older instant read in `zone`), its anchor day
 * (stored, or that day's day of month), and `dueDate` at that day's midnight in `zone`. Every
 * reader goes through this, so a zone change no longer moves a bill (gaps row 231). A bill
 * that drifted to the 28th before 2.8.9 keeps the 28th as its anchor.
 */
export const withBillDays = <T extends StoredBillDays>(bill: T, zone: string): T & { dueDay: string; anchorDay: number } => {
    const dueDay = storedDay(bill.dueDay, bill.dueDate, zone)!;
    return { ...bill, dueDay, anchorDay: bill.anchorDay ?? Number(dueDay.slice(8)), dueDate: dayStart(dueDay, zone) };
};

/** A written due day as stored: the day, its anchor (a new day is a new anchor) and its midnight. */
export const dueDayFields = (value: string | Date, zone: string): { dueDay: string; anchorDay: number; dueDate: Date } => {
    const dueDay = writtenDay(value, zone);
    return { dueDay, anchorDay: Number(dueDay.slice(8)), dueDate: dayStart(dueDay, zone) };
};

/** What paying or skipping the current occurrence writes: the next due day on the anchor. */
export const advanceFields = (bill: { dueDay: string; anchorDay: number; frequency?: Frequency }, zone: string) => {
    const next = stepDueDay(bill.dueDay, bill.anchorDay, bill.frequency);
    return { dueDay: next, anchorDay: bill.anchorDay, dueDate: dayStart(next, zone) };
};

// Zone-local month index, counted from year 0 so two months are comparable with a
// single `>` regardless of the year boundary between them.
const monthOrdinal = (instant: Date, zone: string): number => {
    const { year, month } = partsInZone(instant, zone);
    return year * 12 + (month - 1);
};

export const isSamePeriod = (a: Date, b: Date, zone: string, frequency: Frequency): boolean =>
    frequency === "yearly"
        ? partsInZone(a, zone).year === partsInZone(b, zone).year
        : monthOrdinal(a, zone) === monthOrdinal(b, zone);

export const isFuturePeriod = (dueDate: Date, now: Date, zone: string, frequency: Frequency): boolean =>
    frequency === "yearly"
        ? partsInZone(dueDate, zone).year > partsInZone(now, zone).year
        : monthOrdinal(dueDate, zone) > monthOrdinal(now, zone);

export type BillStateInput = Pick<IBill, "dueDate" | "lastPaidAt" | "status" | "recurring" | "frequency"> & { pausedAt?: Date | null };

export type BillState = {
    /** Nothing to pay before the next period: a paid one-off, or a recurring bill whose due
     *  date has rolled into a future period. */
    settled: boolean;
    /** What the bills list shows. A settled recurring bill reads "paid" only in the period
     *  it was paid in; otherwise it is the next occurrence, "pending". */
    status: "paid" | "pending" | "overdue";
    daysUntilDue: number;
    /** Whether the bills list still shows it: a one-off paid in an earlier period is history. */
    listed: boolean;
    /** A SIP whose holding was archived: listed, but never due, late or payable. */
    paused: boolean;
};

/**
 * The one reading of a bill's state, shared by the bills list, health, reminders, highlights
 * and cash flow. A recurring bill is settled only when its due date is in a future period:
 * paying one month of a bill three months behind moves the due date one month, so it stays
 * overdue (gaps row 10). A one-off is settled once paid, in any later month too (row 9).
 */
export const billState = (bill: BillStateInput, now: Date, zone: string): BillState => {
    const daysUntil = daysUntilDue(bill.dueDate, now, zone);
    const paidThisPeriod = !!bill.lastPaidAt && isSamePeriod(bill.lastPaidAt, now, zone, bill.recurring ? bill.frequency : undefined);
    const at = { daysUntilDue: daysUntil, paused: false };
    if (bill.status === "paid") return { ...at, settled: true, status: "paid", listed: paidThisPeriod };
    if (bill.pausedAt) return { ...at, settled: true, status: "pending", listed: true, paused: true };
    if (bill.recurring && isFuturePeriod(bill.dueDate, now, zone, bill.frequency)) {
        return { ...at, settled: true, status: paidThisPeriod ? "paid" : "pending", listed: true };
    }
    return { ...at, settled: false, status: daysUntil < 0 ? "overdue" : "pending", listed: true };
};

/**
 * Whole zone-local days from today until the bill is due: 0 = today, negative = late.
 *
 * Rounded rather than divided exactly because across a DST change a local day is 23 or
 * 25 hours long, and the truncated version would report "in 6 days" for a week away.
 */
export const daysUntilDue = (dueDate: Date, now: Date, zone: string): number => {
    const today = startOfDayInZone(now, zone).getTime();
    const due = startOfDayInZone(dueDate, zone).getTime();
    return Math.round((due - today) / 86_400_000);
};

/**
 * Whole zone-local days a PAID bill was late by: 0 or negative = on time. Only meaningful
 * for a non-recurring bill — a recurring one's `dueDate` has already rolled forward to its
 * NEXT occurrence by the time this runs (see `markBillPaid`), so comparing it against a
 * past `lastPaidAt` would be checking payment against the wrong due date.
 */
export const daysLate = (dueDate: Date, lastPaidAt: Date, zone: string): number => {
    const due = startOfDayInZone(dueDate, zone).getTime();
    const paid = startOfDayInZone(lastPaidAt, zone).getTime();
    return Math.round((paid - due) / 86_400_000);
};
