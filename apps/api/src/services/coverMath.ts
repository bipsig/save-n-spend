// Returns and warranties (2.9.0, design 4): the rules on a purchase's two dates, which group of
// the list it sits in, and which reminders are due. Pure over `YYYY-MM-DD` calendar days, so it
// can be tested without a clock or a zone; callers pass today and the purchase day in the
// user's zone.

export const RETURN_MAX_YEARS = 1;
export const WARRANTY_MAX_YEARS = 10;
/** Lapsing soon: a return window closing within this many days… */
export const RETURN_SOON_DAYS = 7;
/** …or a warranty ending within this many. Also when its reminder comes (W-2). */
export const WARRANTY_SOON_DAYS = 30;
/** The first return reminder comes this many days before the last day (W-2). */
export const RETURN_REMINDER_DAYS = 2;
/** An expired item leaves the list this long after it ended (W-5). */
export const EXPIRED_KEEP_YEARS = 1;

const DAY_MS = 86_400_000;
const index = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number => Math.round(index(to) - index(from));

/** The same day `years` on; 29 Feb becomes 28 Feb in a year without one. */
export const addYears = (day: string, years: number): string => {
    const y = Number(day.slice(0, 4)) + years;
    const m = Number(day.slice(5, 7));
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${day.slice(5, 7)}-${String(Math.min(Number(day.slice(8, 10)), last)).padStart(2, "0")}`;
};

export type CoverDates = { returnBy?: string | null; warrantyUntil?: string | null };

/** What's wrong with the dates for a purchase on `purchaseDay`, as [field, sentence] pairs. */
export const coverProblems = (purchaseDay: string, dates: CoverDates): [string, string][] => {
    const out: [string, string][] = [];
    const check = (field: "returnBy" | "warrantyUntil", label: string, years: number, span: string) => {
        const day = dates[field];
        if (!day) return;
        if (day < purchaseDay) out.push([field, `${label} can't be before the purchase`]);
        else if (day > addYears(purchaseDay, years)) out.push([field, `${label} can be at most ${span} after the purchase`]);
    };
    check("returnBy", "Return by", RETURN_MAX_YEARS, "a year");
    check("warrantyUntil", "Warranty until", WARRANTY_MAX_YEARS, "10 years");
    return out;
};

export type CoverRow = { returnBy?: string | null; warrantyUntil?: string | null; returnedOn?: string | null };

export type CoverFocus = {
    /** `return` / `warranty`: still open. `returned`: marked returned. `returnClosed` /
     *  `warrantyEnded`: nothing open; the last date that closed. */
    kind: "return" | "warranty" | "returned" | "returnClosed" | "warrantyEnded";
    day: string;
    /** From today to `day`; negative once it's past. */
    daysLeft: number;
};

export type CoverGroup = "soon" | "covered" | "expired";

/** Where a purchase sits in the list and the one date its row talks about, or null when it
 *  has no dates or ended more than a year ago. */
export const coverState = (row: CoverRow, today: string): { group: CoverGroup; focus: CoverFocus } | null => {
    const at = (kind: CoverFocus["kind"], day: string): CoverFocus => ({ kind, day, daysLeft: daysBetween(today, day) });
    const gone = (day: string) => addYears(day, EXPIRED_KEEP_YEARS) < today;
    if (row.returnedOn) return gone(row.returnedOn) ? null : { group: "expired", focus: at("returned", row.returnedOn) };

    const open: CoverFocus[] = [];
    if (row.returnBy && row.returnBy >= today) open.push(at("return", row.returnBy));
    if (row.warrantyUntil && row.warrantyUntil >= today) open.push(at("warranty", row.warrantyUntil));
    if (open.length === 0) {
        const ended = [row.returnBy ? at("returnClosed", row.returnBy) : null, row.warrantyUntil ? at("warrantyEnded", row.warrantyUntil) : null]
            .filter((f): f is CoverFocus => f !== null)
            .sort((a, b) => b.day.localeCompare(a.day))[0];
        if (!ended || gone(ended.day)) return null;
        return { group: "expired", focus: ended };
    }
    const soon = open.filter((f) => f.daysLeft <= (f.kind === "return" ? RETURN_SOON_DAYS : WARRANTY_SOON_DAYS)).sort((a, b) => a.day.localeCompare(b.day));
    if (soon.length) return { group: "soon", focus: soon[0] };
    return { group: "covered", focus: open.sort((a, b) => a.day.localeCompare(b.day))[0] };
};

/** The list order: soon and covered by the nearest date, expired newest first. */
export const coverOrder = (a: { group: CoverGroup; focus: CoverFocus }, b: { group: CoverGroup; focus: CoverFocus }): number =>
    a.group === "expired" ? b.focus.day.localeCompare(a.focus.day) : a.focus.day.localeCompare(b.focus.day);

export type CoverReminder = { occasion: "return2d" | "returnLast" | "warranty30d"; day: string; daysLeft: number; dedupeKey: string };

/**
 * The reminders due today for one purchase (W-2): two days before the return window closes,
 * on its last day, and 30 days before the warranty ends. A day the job didn't run is caught up
 * the next day it does (inside each window); the dedupe key is per purchase, date and occasion,
 * so each fires once. A returned purchase has none.
 */
export const coverReminders = (id: string, row: CoverRow, today: string): CoverReminder[] => {
    if (row.returnedOn) return [];
    const out: CoverReminder[] = [];
    if (row.returnBy) {
        const left = daysBetween(today, row.returnBy);
        if (left === 0) out.push({ occasion: "returnLast", day: row.returnBy, daysLeft: 0, dedupeKey: `cover:${id}:return:${row.returnBy}:last` });
        else if (left > 0 && left <= RETURN_REMINDER_DAYS) out.push({ occasion: "return2d", day: row.returnBy, daysLeft: left, dedupeKey: `cover:${id}:return:${row.returnBy}:2d` });
    }
    if (row.warrantyUntil) {
        const left = daysBetween(today, row.warrantyUntil);
        if (left > 0 && left <= WARRANTY_SOON_DAYS) out.push({ occasion: "warranty30d", day: row.warrantyUntil, daysLeft: left, dedupeKey: `cover:${id}:warranty:${row.warrantyUntil}:30d` });
    }
    return out;
};
