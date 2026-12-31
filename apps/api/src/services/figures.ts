import mongoose from "mongoose";
import Account from "../models/Account";
import Transaction from "../models/Transaction";
import { addDaysInZone, startOfDayInZone } from "../utils/timezone";
import { rowsFor, type TripRule } from "./tripEntries";
import { currentStreak, STREAK_LOOKBACK_DAYS } from "./streakMath";

// The figures more than one screen shows, each worked out once (gaps rows 111, 112, 114, 116):
// the dashboard, Insights, Review, Health and the digests call these rather than writing their
// own query. Every window is half-open, `[start, end)`.

type UserId = string | mongoose.Types.ObjectId;
const oidOf = (userId: UserId) => new mongoose.Types.ObjectId(String(userId));

/** A window; either end left open when null. */
export type Window = { start: Date | null; end: Date | null };

/**
 * Where a "so far" figure stops: `end`, or the end of today in `zone` while the window is still
 * running. An entry dated later than today counts from its own day on, as the charts have it
 * (SNS-63 ruling), so a total and the chart under it agree.
 */
export const soFar = (end: Date, zone: string, now = new Date()): Date => {
    const tomorrow = addDaysInZone(startOfDayInZone(now, zone), zone, 1);
    return end < tomorrow ? end : tomorrow;
};

/** Income and spending in a window. `tripExpense` is the trip part of `expense` (under the
 *  2.8.6 rule, each closed trip on its close day); `count` is the rows behind both. */
export type Flow = { income: number; expense: number; tripExpense: number; count: number };

const within = ({ start, end }: Window) =>
    start || end ? { occurredAt: { ...(start ? { $gte: start } : {}), ...(end ? { $lt: end } : {}) } } : {};

/** Income and spending in `window`: transfers and balance corrections are neither. */
export const flowTotals = async (userId: UserId, window: Window, rule?: TripRule): Promise<Flow> => {
    const rows = await Transaction.aggregate<{ _id: string; total: number; trips: number; count: number }>([
        ...rowsFor(rule, { userId: oidOf(userId), type: { $in: ["income", "expense"] }, ...within(window) }),
        { $group: { _id: "$type", total: { $sum: "$amount" }, trips: { $sum: { $cond: [{ $gt: ["$tripId", null] }, "$amount", 0] } }, count: { $sum: 1 } } },
    ]);
    const of = (type: string) => rows.find((r) => r._id === type);
    return {
        income: of("income")?.total ?? 0,
        expense: of("expense")?.total ?? 0,
        tripExpense: of("expense")?.trips ?? 0,
        count: rows.reduce((n, r) => n + r.count, 0),
    };
};

/** One zone-local day's spending: `total` with trips, `everyday` without. */
export type DaySpend = { _id: string; total: number; everyday: number };

/** Spending per zone-local day (`YYYY-MM-DD`) in `window`, days with none left out. */
export const spendByDay = (userId: UserId, window: Window, zone: string, rule?: TripRule): Promise<DaySpend[]> =>
    Transaction.aggregate<DaySpend>([
        ...rowsFor(rule, { userId: oidOf(userId), type: "expense", ...within(window) }),
        { $group: { _id: { $dateToString: { date: "$occurredAt", format: "%Y-%m-%d", timezone: zone } }, total: { $sum: "$amount" }, everyday: { $sum: { $cond: [{ $gt: ["$tripId", null] }, 0, "$amount"] } } } },
    ]);

/** The days something was spent: the days a "no-spend day" is not. An income, a transfer or a
 *  correction doesn't make a day a spend day; those count in "active days" instead. `pick`
 *  chooses the everyday figure when trips are to be left out. */
export const spendDayKeys = (days: DaySpend[], pick: (d: DaySpend) => number = (d) => d.total): Set<string> =>
    new Set(days.filter((d) => pick(d) > 0).map((d) => d._id));

/** Which spending a rate counts: every expense (trips as the rule has them), or everyday only. */
export type SpendScope = "all" | "everyday";

/**
 * Spending per day over `window`: the window's whole zone-local days, or, while it is still
 * running, the days up to and including today. One rate for every "typical daily spending" a
 * screen shows (gaps row 112).
 */
export const spendRate = async (userId: UserId, window: { start: Date; end: Date }, zone: string, scope: SpendScope, rule?: TripRule, now = new Date()): Promise<number> => {
    const [row] = await Transaction.aggregate<{ total: number; everyday: number }>([
        ...rowsFor(rule, { userId: oidOf(userId), type: "expense", ...within(window) }),
        { $group: { _id: null, total: { $sum: "$amount" }, everyday: { $sum: { $cond: [{ $gt: ["$tripId", null] }, 0, "$amount"] } } } },
    ]);
    const spent = scope === "all" ? row?.total ?? 0 : row?.everyday ?? 0;
    return Math.round(spent / Math.max(1, rateDays(window, zone, now)));
};

/** The days a rate divides by (`spendRate`): calendar days, both ends floored to the zone's
 *  midnight, so a 23- or 25-hour DST day is still one day. */
export const rateDays = ({ start, end }: { start: Date; end: Date }, zone: string, now: Date): number => {
    const days = (from: Date, to: Date) => Math.round((startOfDayInZone(to, zone).getTime() - startOfDayInZone(from, zone).getTime()) / 86_400_000);
    return end > now ? days(start, now) + 1 : days(start, end);
};

/** What the accounts you still have hold today: net worth (archived accounts left out). */
export const netWorth = async (userId: UserId): Promise<number> => {
    const [row] = await Account.aggregate<{ total: number }>([
        { $match: { userId: oidOf(userId), isArchived: false } },
        { $group: { _id: null, total: { $sum: "$balance" } } },
    ]);
    return row?.total ?? 0;
};

/**
 * The logging streak as of `asOf`: consecutive zone-local days with a logged transaction (a
 * balance correction isn't one), ending on `asOf`'s day. Rows after that day don't count, so a
 * past period's streak is the one it ended with.
 */
export const loggingStreak = async (userId: UserId, zone: string, asOf: Date): Promise<number> => {
    const dayEnd = addDaysInZone(startOfDayInZone(asOf, zone), zone, 1);
    const dayRows = await Transaction.aggregate<{ _id: string }>([
        {
            $match: {
                userId: oidOf(userId),
                type: { $nin: ["positiveAdjustment", "negativeAdjustment"] },
                occurredAt: { $gte: addDaysInZone(asOf, zone, -STREAK_LOOKBACK_DAYS), $lt: dayEnd },
            },
        },
        { $group: { _id: { $dateToString: { date: "$occurredAt", format: "%Y-%m-%d", timezone: zone } } } },
    ]);
    return currentStreak(new Set(dayRows.map((r) => r._id)), asOf, zone);
};
