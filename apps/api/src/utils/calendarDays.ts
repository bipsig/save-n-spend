import { AppError } from "./AppError";
import { dayBoundsFromKeyInZone, dayKeyInZone } from "./timezone";

// A bill's due day, a goal's target date and a holding's start are calendar days, not moments.
// From 2.8.9 each is stored as `YYYY-MM-DD` (`dueDay`, `deadlineDay`, `investedSinceDay`) beside
// the instant older builds wrote, so changing the account's zone no longer moves them. Records
// saved before 2.8.9 have only the instant: it was midnight in the account's zone when saved, so
// it is read back as a day in that zone. There is no migration.

/** The day a date-only field names: the stored day, else the older instant read in `zone`. */
export const storedDay = (day: string | null | undefined, legacy: Date | string | null | undefined, zone: string): string | null =>
    day || (legacy ? dayKeyInZone(new Date(legacy), zone) : null);

/** Midnight of `day` in `zone`. Replies still carry this instant in the old field, because the
 *  2.8.8 app reads that field as an instant in the account's zone. */
export const dayStart = (day: string, zone: string): Date => dayBoundsFromKeyInZone(day, zone).start;

/** A written date-only value as the day to store: 2.8.9 sends the day, older apps an instant
 *  they made at midnight in the account's zone. */
export const writtenDay = (value: string | Date, zone: string): string =>
    typeof value === "string" ? value : dayKeyInZone(value, zone);

/** A goal as read and replied: `deadline` at midnight of its target day in `zone`, with the
 *  day beside it. A goal with no target date is returned as it is. */
export const withDeadlineDay = <T extends { deadline?: Date | null; deadlineDay?: string | null }>(goal: T, zone: string): T => {
    const deadlineDay = storedDay(goal.deadlineDay, goal.deadline, zone);
    return deadlineDay ? { ...goal, deadline: dayStart(deadlineDay, zone), deadlineDay } : goal;
};

/** A written target date as stored: the day and its midnight, or both cleared. */
export const deadlineFields = (value: string | Date | null, zone: string): { deadline: Date | null; deadlineDay: string | null } => {
    if (value === null) return { deadline: null, deadlineDay: null };
    const day = writtenDay(value, zone);
    return { deadline: dayStart(day, zone), deadlineDay: day };
};

const FUTURE_START = "The start date can't be in the future";

/** A holding's start as written to the account: the day, and its midnight in the old field.
 *  A day after today in the account's zone is refused like any other bad field. */
export const startDayFields = (value: string | Date | null, zone: string, now = new Date()): { investedSince: Date | null; investedSinceDay: string | null } => {
    if (value === null) return { investedSince: null, investedSinceDay: null };
    const day = writtenDay(value, zone);
    if (day > dayKeyInZone(now, zone)) {
        throw new AppError(400, FUTURE_START, { code: "invalid_input", issues: [{ path: "investedSince", message: FUTURE_START }] });
    }
    return { investedSince: dayStart(day, zone), investedSinceDay: day };
};
