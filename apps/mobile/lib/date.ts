import { duePhrase, type BillStatus, type BillFrequency } from "@save-n-spend/types";
import {
  appZone,
  calendarDate,
  calendarDaysBetween,
  calendarFromKey,
  calendarToday,
  instantInZone,
  startOfCalendarDay,
  zonedParts,
} from "@/lib/zone";
import { capitalise, formatInstant } from "@/lib/format/date";

// Every label here names a DAY, and a day only exists inside a zone — so they all read the
// account's zone, not the device's (see lib/zone), and "Today" means the day the server
// counted the amount under.
//
// The zone is read imperatively rather than passed in: these are called from row renderers
// and template strings everywhere, and a zone change re-renders the screen anyway.

// An ISO `occurredAt` into a short display string for rows: "Today, 3:58 pm", "12 Nov",
// "5 Mar 2025".
export const formatTxnDate = (iso: string): string => formatInstant(iso, "dayTime");

// "Paid today" / "Paid 23 Jan" / "Overdue by 2 days" / "Due today" / "Due in 3 days".
// A paid bill gets a date, never a time.
export const formatDueLabel = (dueDate: string, status: BillStatus, paidAt?: string | null): string => {
  if (status === "paid") {
    return `Paid ${formatInstant(paidAt ?? dueDate, "relativeDay")}`;
  }

  const zone = appZone();
  // Whole calendar days — the same count the server calls this bill overdue by.
  const diffDays = calendarDaysBetween(calendarToday(zone), calendarDate(new Date(dueDate), zone));

  return capitalise(duePhrase(diffDays));
};

// Roll a recurring bill's due date forward one cycle — the client's rehearsal of what the
// server does on payment: the bill's anchor day, clamped to the month, so a bill on the 31st
// is due 28 Feb and then 31 Mar (gaps row 229). A 2.8.8 API sends no anchor: today's day.
export const rollDueDate = (bill: { dueDate: string; dueDay?: string; anchorDay?: number; frequency?: BillFrequency }): string => {
  const zone = appZone();
  const day = bill.dueDay ? calendarFromKey(bill.dueDay) : calendarDate(new Date(bill.dueDate), zone);
  const anchor = bill.anchorDay ?? day.getUTCDate();

  const year = day.getUTCFullYear() + (bill.frequency === "yearly" ? 1 : 0);
  const month = day.getUTCMonth() + (bill.frequency === "yearly" ? 0 : 1);
  // Day 0 of the following month is the last day of this one.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const rolled = new Date(Date.UTC(year, month, Math.min(anchor, lastDay)));
  return startOfCalendarDay(rolled, zone).toISOString();
};

// "12 Aug 2026" — full due-date display for sheets (spec: "next due rolls to …").
export const formatFullDate = (iso: string): string => formatInstant(iso, "dayYear");

// Pickers. The native picker works in the phone's own zone: the Date it shows and hands back
// means its LOCAL fields, the wheels the user spun. Everything below crosses between that and
// the account's zone, so a picker never opens on the day before and never carries the phone's
// hour into a day off (gaps rows 228 and 58).

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar date (UTC fields) as the picker Date showing that day. */
const calendarToPicker = (calendar: Date): Date =>
  new Date(calendar.getUTCFullYear(), calendar.getUTCMonth(), calendar.getUTCDate());

/** A stored day-only value, a `YYYY-MM-DD` key (2.8.9 on) or an instant (midnight in the
 *  account zone, as older builds saved it), as the picker Date on that account-zone day. */
export const dayToPicker = (value: string): Date =>
  calendarToPicker(DAY_KEY.test(value) ? calendarFromKey(value) : calendarDate(new Date(value), appZone()));

/** A picked day as the `YYYY-MM-DD` the API stores. Only the wheels' fields are read. */
export const pickerToDay = (picked: Date): string =>
  `${picked.getFullYear()}-${String(picked.getMonth() + 1).padStart(2, "0")}-${String(picked.getDate()).padStart(2, "0")}`;

/** A picked day before today in the account's zone. New goal deadlines and new bill due dates
 *  are refused with this on save rather than floored on the wheel: an iOS wheel spun from
 *  December into January reads as this year's January and snaps back to a floor (SNS-246). */
export const beforeToday = (picked: Date): boolean => pickerToDay(picked) < pickerToDay(startOfToday());

/** Today in the account's zone, as a picker Date: the floor for "today or later" pickers and
 *  the default for a new day. When the zone can't be read (a phone once opened a new trip's
 *  pickers on 1970 with no wheel moving), the phone's own today, so a picker always opens on a
 *  real day. */
export const startOfToday = (): Date => {
  const zone = appZone();
  try {
    const today = calendarToPicker(calendarToday(zone));
    if (Number.isFinite(today.getTime()) && today.getFullYear() >= 2000) return today;
    console.warn(`startOfToday: zone ${zone} gave ${today.toString()}, using the phone's day`);
  }
  catch (err) {
    console.warn(`startOfToday: zone ${zone} unreadable, using the phone's day`, err);
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

/** An instant as the picker Date whose local fields read the account zone's clock: the "When"
 *  of a transaction, shown and edited where the user's money is counted. */
export const instantToPicker = (instant: Date, zone = appZone()): Date => {
  const p = zonedParts(instant, zone);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute);
};

/** The inverse: the wheels' day and time, read as a clock in the account zone. */
export const pickerToInstant = (picked: Date, zone = appZone()): Date =>
  instantInZone(zone, picked.getFullYear(), picked.getMonth() + 1, picked.getDate(), picked.getHours(), picked.getMinutes());

const minuteOf = (d: Date): number => Math.floor(d.getTime() / 60_000);

/**
 * A pick on wheels opened at `opened` (an instant), back as an instant. When the time on the
 * wheels was left as it opened, the account's own time of day is kept: an account time inside
 * the phone's spring-forward gap (01:30 in London on 28 Mar) has no picker Date, so the wheels
 * show it an hour on, and only a time the user spun is read off them (gaps row 241).
 */
export const pickedToInstant = (picked: Date, opened: Date, zone = appZone()): Date => {
  const shown = instantToPicker(opened, zone);
  const sameTime = new Date(picked.getFullYear(), picked.getMonth(), picked.getDate(), shown.getHours(), shown.getMinutes());
  if (minuteOf(sameTime) !== minuteOf(picked)) return pickerToInstant(picked, zone);
  const p = zonedParts(opened, zone);
  return instantInZone(zone, picked.getFullYear(), picked.getMonth() + 1, picked.getDate(), p.hour, p.minute);
};

