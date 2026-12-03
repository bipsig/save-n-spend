import { AppError } from "./AppError";
import { dayBoundsFromKeyInZone, dayKeyInZone } from "./timezone";

// A bill's due day, a goal's target date and a holding's start are calendar days, not moments.
// Each is stored three ways: the day as `YYYY-MM-DD` (`dueDay`, `deadlineDay`,
// `investedSinceDay`, from 2.8.9), the instant older builds read (`dueDate`, `deadline`,
// `investedSince`: the day's midnight in the account's zone), and, from 2.9.0, that instant
// as it was when the day was written (`dueDayAt`, `deadlineDayAt`, `investedSinceDayAt`).
//
// An API that knows no day (2.8.8, after a Render rollback) moves only the instant. So the
// day is trusted only while the instant is still the one written with it; otherwise the day
// is read from the instant, as that API did (gaps row 240). Records saved before 2.8.9 have
// only the instant, and are given a day the first time they are read or the zone changes
// (gaps row 231, services/storedDays).

type When = Date | string | null | undefined;

const sameInstant = (a: When, b: When): boolean => !!a && !!b && new Date(a).getTime() === new Date(b).getTime();

/** Midnight of `day` in `zone`. Replies still carry this instant in the old field, because the
 *  2.8.8 app reads that field as an instant in the account's zone. */
export const dayStart = (day: string, zone: string): Date => dayBoundsFromKeyInZone(day, zone).start;

/**
 * Whether the stored `day` still names the record: its instant is the one written with it
 * (`at`), or, on a 2.8.9 record that has no `at`, still that day's midnight in `zone`.
 */
export const dayHolds = (day: string | null | undefined, at: When, instant: When, zone: string): boolean =>
    !!day && (at ? sameInstant(at, instant) : sameInstant(dayStart(day, zone), instant));

/** The day a date-only field names: the stored day while it holds, else the instant read in `zone`. */
export const storedDay = (day: string | null | undefined, at: When, instant: When, zone: string): string | null =>
    dayHolds(day, at, instant, zone) ? day! : instant ? dayKeyInZone(new Date(instant), zone) : null;

/** A written date-only value as the day to store: 2.8.9 on sends the day, older apps an
 *  instant they made at midnight in the account's zone. */
export const writtenDay = (value: string | Date, zone: string): string =>
    typeof value === "string" ? value : dayKeyInZone(value, zone);

/** What storing `day` writes, under a model's three field names. `null` clears all three. */
export const dayWrite = (keys: DayKeys, day: string | null, zone: string): Record<string, string | Date | null> => {
    const instant = day ? dayStart(day, zone) : null;
    return { [keys.day]: day, [keys.instant]: instant, [keys.at]: instant };
};

export type DayKeys = { day: string; instant: string; at: string };
export const BILL_DAY = { day: "dueDay", instant: "dueDate", at: "dueDayAt" } as const;
export const GOAL_DAY = { day: "deadlineDay", instant: "deadline", at: "deadlineDayAt" } as const;
export const START_DAY = { day: "investedSinceDay", instant: "investedSince", at: "investedSinceDayAt" } as const;

/** The day a stored record names under `keys`, as `storedDay` reads it. */
export const recordDay = (doc: object, keys: DayKeys, zone: string): string | null => {
    const r = doc as Record<string, When>;
    return storedDay(r[keys.day] as string | null | undefined, r[keys.at], r[keys.instant], zone);
};

/** Whether a stored record needs its day written: no day or no `at` yet, or a day an older
 *  API left behind. A record with no date at all needs nothing. */
export const needsDayWrite = (doc: object, keys: DayKeys): boolean => {
    const r = doc as Record<string, When>;
    if (!r[keys.instant]) return !!r[keys.day];
    return !r[keys.day] || !r[keys.at] || !sameInstant(r[keys.at], r[keys.instant]);
};

/** A holding as replied: its start day and that day's midnight in `zone`, as read. */
export const withStartDay = <T extends { investedSince?: Date | null; investedSinceDay?: string | null; investedSinceDayAt?: Date | null }>(account: T, zone: string): T => {
    const { investedSinceDayAt: _at, ...rest } = account;
    const day = recordDay(account, START_DAY, zone);
    if (day) return { ...rest, investedSince: dayStart(day, zone), investedSinceDay: day } as T;
    return (account.investedSinceDay ? { ...rest, investedSinceDay: null } : rest) as T;
};

/** A goal as read and replied: `deadline` at midnight of its target day in `zone`, with the
 *  day beside it. A goal with no target date is returned as it is. */
export const withDeadlineDay = <T extends { deadline?: Date | null; deadlineDay?: string | null; deadlineDayAt?: Date | null }>(goal: T, zone: string): T => {
    const { deadlineDayAt: _at, ...rest } = goal;
    const deadlineDay = storedDay(goal.deadlineDay, goal.deadlineDayAt, goal.deadline, zone);
    if (deadlineDay) return { ...rest, deadline: dayStart(deadlineDay, zone), deadlineDay } as T;
    return (goal.deadlineDay ? { ...rest, deadlineDay: null } : rest) as T;
};

/** A written target date as stored: the day, its midnight and the midnight written with it,
 *  or all three cleared. */
export const deadlineFields = (value: string | Date | null, zone: string) => {
    const day = value === null ? null : writtenDay(value, zone);
    return dayWrite(GOAL_DAY, day, zone) as { deadline: Date | null; deadlineDay: string | null; deadlineDayAt: Date | null };
};

const FUTURE_START = "The start date can't be in the future";

/** A holding's start as written to the account: the day, its midnight in the old field and
 *  that midnight again as written with the day. A day after today in the account's zone is
 *  refused like any other bad field. */
export const startDayFields = (value: string | Date | null, zone: string, now = new Date()) => {
    const day = value === null ? null : writtenDay(value, zone);
    if (day && day > dayKeyInZone(now, zone)) {
        throw new AppError(400, FUTURE_START, { code: "invalid_input", issues: [{ path: "investedSince", message: FUTURE_START }] });
    }
    return dayWrite(START_DAY, day, zone) as { investedSince: Date | null; investedSinceDay: string | null; investedSinceDayAt: Date | null };
};
