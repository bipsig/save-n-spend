import { partsInZone, startOfDayInZone } from "../utils/timezone";
import { BILL_DAY, dayHolds, dayStart, dayWrite, storedDay, writtenDay } from "../utils/calendarDays";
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

type StoredBillDays = { dueDate: Date; dueDay?: string | null; dueDayAt?: Date | null; anchorDay?: number | null; settledDue?: string | null };

const dayOfMonth = (day: string): number => Number(day.slice(8));

/** The anchor of a day an older API wrote: the stored anchor while the day is that anchor
 *  clamped to its month (a payment stepped it), else the day itself (an edit moved it). */
const anchorAfterOlderWrite = (day: string, anchorDay: number | null | undefined): number => {
    const [y, m] = day.split("-").map(Number);
    return anchorDay && dayOfMonth(day) === Math.min(anchorDay, daysIn(y, m)) ? anchorDay : dayOfMonth(day);
};

/**
 * A bill as read: its due day, its anchor day, and `dueDate` at that day's midnight in
 * `zone`. Every reader goes through this, so a zone change no longer moves a bill (gaps row
 * 231). A bill that drifted to the 28th before 2.8.9 keeps the 28th as its anchor.
 *
 * When an older API has moved the due date since the day was written (utils/calendarDays),
 * the day is read from the due date, and `settledDue` is dropped with it: it named an
 * occurrence that API has since paid or moved, so the bill is read as 2.8.8 read it
 * (`settledThrough`) and a payment made there is not taken again (gaps row 240).
 */
export const withBillDays = <T extends StoredBillDays>(bill: T, zone: string): T & { dueDay: string; anchorDay: number } => {
    const { dueDayAt: _at, settledDue, ...rest } = bill;
    const holds = dayHolds(bill.dueDay, bill.dueDayAt, bill.dueDate, zone);
    const dueDay = storedDay(bill.dueDay, bill.dueDayAt, bill.dueDate, zone)!;
    const anchorDay = holds ? bill.anchorDay ?? dayOfMonth(dueDay) : anchorAfterOlderWrite(dueDay, bill.anchorDay);
    return {
        ...rest,
        ...(holds && settledDue !== undefined ? { settledDue } : {}),
        dueDay,
        anchorDay,
        dueDate: dayStart(dueDay, zone),
    } as T & { dueDay: string; anchorDay: number };
};

/** A written due day as stored: the day, its anchor (a new day is a new anchor), its midnight
 *  and that midnight as written with the day. */
export const dueDayFields = (value: string | Date, zone: string) => {
    const dueDay = writtenDay(value, zone);
    return { ...billDays(dueDay, zone), anchorDay: dayOfMonth(dueDay) };
};

export const billDays = (dueDay: string, zone: string) =>
    dayWrite(BILL_DAY, dueDay, zone) as { dueDay: string; dueDate: Date; dueDayAt: Date };

/**
 * The update that stores a bill's day as `read` (withBillDays) has it: the day fields, its
 * anchor, and `settledDue` removed when the read dropped it. Every write that keeps or moves
 * the day goes through this, so a stored day is never left behind an older API's due date.
 */
export const billDayUpdate = (stored: { settledDue?: string | null }, read: { dueDay: string; anchorDay: number; settledDue?: string | null }, zone: string) => ({
    $set: { ...billDays(read.dueDay, zone), anchorDay: read.anchorDay },
    ...(read.settledDue === undefined && stored.settledDue !== undefined ? { $unset: { settledDue: 1 as const } } : {}),
});

/** What paying or skipping the current occurrence writes: the next due day on the anchor,
 *  and the occurrence it settled (`billState`). */
export const advanceFields = (bill: { dueDay: string; anchorDay: number; frequency?: Frequency }, zone: string) => {
    const next = stepDueDay(bill.dueDay, bill.anchorDay, bill.frequency);
    return { ...billDays(next, zone), anchorDay: bill.anchorDay, settledDue: bill.dueDay };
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

export type BillStateInput = Pick<IBill, "dueDate" | "lastPaidAt" | "status" | "recurring" | "frequency"> & {
    pausedAt?: Date | null;
    reminderDays?: number | null;
    settledDue?: string | null;
};

const periodOf = (instant: Date, zone: string, frequency: Frequency): number =>
    frequency === "yearly" ? partsInZone(instant, zone).year : monthOrdinal(instant, zone);

/**
 * The last period a recurring bill was paid or skipped for: the period of `settledDue`. A bill
 * created from 2.8.9 starts with `null`, nothing settled. An older bill has no `settledDue`;
 * its due date only ever moved by paying or skipping, so the period before its due date is
 * read as settled, which is what 2.8.8 assumed.
 */
const settledThrough = (bill: BillStateInput, zone: string): number => {
    if (bill.settledDue === null) return -Infinity;
    if (typeof bill.settledDue === "string") return periodOf(dayStart(bill.settledDue, zone), zone, bill.frequency);
    return periodOf(bill.dueDate, zone, bill.frequency) - 1;
};

export type BillState = {
    /** Nothing to pay before the next period: a paid one-off, or a recurring bill already paid
     *  or skipped for this period whose next due day is further off than its reminder lead. */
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
 * The one reading of a bill's state, shared by the bills list, Pay and Skip, health,
 * reminders, highlights and cash flow. A recurring bill due this period or earlier is never
 * settled: paying one month of a bill three months behind moves the due date one month, so it
 * stays overdue (gaps row 10). One due in a later period is settled only when this period was
 * already paid or skipped AND it is further off than the reminder lead: a bill due on the 2nd
 * is payable from the day its "due in 3 days" reminder goes out (gaps row 230). Paying early
 * settles that occurrence and moves to the next one. A one-off is settled once paid, in any
 * later month too (row 9).
 *
 * `userLead` is the account's bill reminder lead; a bill's own `reminderDays` wins, as in the
 * reminder job.
 */
export const billState = (bill: BillStateInput, now: Date, zone: string, userLead?: number | null): BillState => {
    const daysUntil = daysUntilDue(bill.dueDate, now, zone);
    const paidThisPeriod = !!bill.lastPaidAt && isSamePeriod(bill.lastPaidAt, now, zone, bill.recurring ? bill.frequency : undefined);
    const at = { daysUntilDue: daysUntil, paused: false };
    if (bill.status === "paid") return { ...at, settled: true, status: "paid", listed: paidThisPeriod };
    if (bill.pausedAt) return { ...at, settled: true, status: "pending", listed: true, paused: true };
    const lead = bill.reminderDays ?? userLead ?? DEFAULT_BILL_LEAD;
    if (bill.recurring && isFuturePeriod(bill.dueDate, now, zone, bill.frequency)
        && settledThrough(bill, zone) >= periodOf(now, zone, bill.frequency) && daysUntil > lead) {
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
