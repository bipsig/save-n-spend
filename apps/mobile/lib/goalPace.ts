import type { IGoal } from "@save-n-spend/types";
import { calendarDate, calendarDaysBetween, instantInZone, zonedParts } from "./zone";

/** An average calendar month in days, as the API's services/goalPace counts it. */
const MONTH_DAYS = 365.25 / 12;

export type GoalPace = {
  /** Null when there's no saving rate yet to project from (nothing saved) — not zero,
   *  since zero would read as "any day now". */
  monthsNeeded: number | null;
  projectedDate: string | null; // ISO
};

/** `months` on from `now` on the same zone-local clock, the day clamped to the month: on 30 Jan,
 *  one month on is 28 Feb, not 2 March (gaps row 232). The API's addMonthsInZone. */
export const addMonthsClamped = (now: Date, zone: string, months: number): Date => {
  const p = zonedParts(now, zone);
  const total = p.year * 12 + (p.month - 1) + months;
  const [year, month] = [Math.floor(total / 12), (total % 12) + 1];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return instantInZone(zone, year, month, Math.min(p.day, last), p.hour, p.minute);
};

/**
 * Saved per month since created (at least one month), projected forward to the target: the
 * API's goalPace, which Goal watch, the goal highlight and the health score all read (gaps
 * row 27), run here for every goal. Deadline-agnostic on purpose: "how's it going", not a
 * pass/fail against a date.
 */
export const goalPace = (goal: Pick<IGoal, "target" | "saved" | "createdAt">, now: Date, zone: string): GoalPace => {
  const remaining = goal.target - goal.saved;
  if (remaining <= 0) return { monthsNeeded: 0, projectedDate: null };

  const daysRunning = calendarDaysBetween(calendarDate(new Date(goal.createdAt), zone), calendarDate(now, zone));
  const rate = goal.saved / Math.max(1, daysRunning / MONTH_DAYS);
  if (rate <= 0) return { monthsNeeded: null, projectedDate: null };

  const monthsNeeded = Math.ceil(remaining / rate);
  return { monthsNeeded, projectedDate: addMonthsClamped(now, zone, monthsNeeded).toISOString() };
};
