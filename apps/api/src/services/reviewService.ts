import mongoose from "mongoose";
import Account from "../models/Account";
import Bill from "../models/Bill";
import Goal from "../models/Goal";
import GoalContributionLog from "../models/GoalContributionLog";
import Transaction from "../models/Transaction";
import { categoryBreakdown, parsePeriod } from "./insightsService";
import { buildTimeline } from "./reviewTimelineService";
import { netWorthAtBoundaries } from "./netWorthHistoryService";
import { daysLate, stepDueDay, withBillDays } from "./billService";
import { noSpendDays } from "./reviewMath";
import { flowTotals, loggingStreak, netWorth as netWorthNow, spendByDay, spendDayKeys } from "./figures";
import { wholeDays } from "./highlightSnapshotMath";
import { dayKeyInZone, partsInZone } from "../utils/timezone";
import { dayStart } from "../utils/calendarDays";
import { formatAmount, formatPercent } from "../utils/money";
import type { ReviewPayload } from "@save-n-spend/types";
import { everydayMatch, rowsFor, TRIPS_CATEGORY, type TripRule } from "./tripEntries";
import { shortDay } from "../utils/dateLabel";

/** Days with anything logged (not a balance correction): "active days". Under 2.8.6 a trip's
 *  own days don't count; its close day does, as one expense. */
const activeDayCount = async (oid: mongoose.Types.ObjectId, zone: string, start: Date, end: Date, rule?: TripRule): Promise<number> => {
    const rows = await Transaction.aggregate<{ _id: string }>([
        ...rowsFor(rule, {
            userId: oid,
            type: { $nin: ["positiveAdjustment", "negativeAdjustment"] },
            occurredAt: { $gte: start, $lt: end },
        }),
        { $group: { _id: { $dateToString: { date: "$occurredAt", format: "%Y-%m-%d", timezone: zone } } } },
    ]);
    return rows.length;
};

const weekLabel = (start: Date, end: Date, zone: string): string => {
    const lastDay = new Date(end.getTime() - 1);
    const startParts = partsInZone(start, zone);
    const endParts = partsInZone(lastDay, zone);
    const startFmt = shortDay(start, zone);
    if (startParts.month === endParts.month && startParts.year === endParts.year) {
        return `${startFmt} – ${endParts.day}`;
    }
    const endFmt = shortDay(lastDay, zone);
    return `${startFmt} – ${endFmt}`;
};

const composeVerdict = (saved: number, previousSaved: number) => {
    const headline = `${formatAmount(saved)} saved this period`;
    if (previousSaved === 0) {
        return { headline, detail: "No prior period with any saving to compare against yet." };
    }
    const change = (saved - previousSaved) / Math.abs(previousSaved);
    const detail = formatPercent(change) === "0.0%"
        ? "About the same as last time."
        : change > 0
            ? `Up ${formatPercent(change)} from last time.`
            : `Down ${formatPercent(-change)} from last time.`;
    return { headline, detail };
};

/**
 * Bills paid, due and paid late in a period (gaps row 44). A payment counts in the period it
 * was made, through the bill and due day Pay tags it with, so a later payment can't take it
 * out of a closed period. A bill with no tagged payment in the period still counts as paid
 * when its `lastPaidAt` falls in it, which is how payments made before the tag read.
 *
 * Due: a one-off on the day it names; a recurring bill on each occurrence a payment settled,
 * and on its current due day and every step after it (an unpaid occurrence stays due). A
 * skipped occurrence has no record, so it isn't due.
 */
const billsInPeriod = async (oid: mongoose.Types.ObjectId, zone: string, start: Date, end: Date): Promise<ReviewPayload["bills"]> => {
    const [firstDay, endDay] = [dayKeyInZone(start, zone), dayKeyInZone(end, zone)];
    const inPeriod = (day: string) => day >= firstDay && day < endDay;
    const [stored, payments] = await Promise.all([
        Bill.find({ userId: oid }).select("name dueDate dueDay dueDayAt anchorDay lastPaidAt recurring frequency pausedAt").lean(),
        Transaction.find({
            userId: oid,
            billId: { $type: "objectId" },
            $or: [{ occurredAt: { $gte: start, $lt: end } }, { billDueDay: { $gte: firstDay, $lt: endDay } }],
        }).select("billId billDueDay occurredAt").lean(),
    ]);
    const paidIn = new Map<string, { dueDay: string; at: Date }[]>();
    const settledIn = new Set<string>();
    for (const p of payments) {
        if (!p.billDueDay) continue;
        const id = String(p.billId);
        if (p.occurredAt >= start && p.occurredAt < end) paidIn.set(id, [...(paidIn.get(id) ?? []), { dueDay: p.billDueDay, at: p.occurredAt }]);
        if (inPeriod(p.billDueDay)) settledIn.add(id);
    }

    let paidCount = 0;
    let dueCount = 0;
    const late: { name: string; daysLate: number }[] = [];
    for (const b of stored.map((bill) => withBillDays(bill, zone))) {
        const id = String(b._id);
        const tagged = paidIn.get(id);
        const paidByDate = !!b.lastPaidAt && b.lastPaidAt >= start && b.lastPaidAt < end;
        if (tagged || paidByDate) paidCount += 1;

        const lateBy = tagged
            ? Math.max(...tagged.map((p) => daysLate(dayStart(p.dueDay, zone), p.at, zone)))
            : paidByDate && !b.recurring ? daysLate(b.dueDate, b.lastPaidAt as Date, zone) : 0;
        if (lateBy > 0) late.push({ name: b.name, daysLate: lateBy });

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

export const buildReview = async (
    userId: string,
    zone: string,
    period: "week" | "month",
    offset: number,
    rule?: TripRule,
): Promise<ReviewPayload> => {
    const oid = new mongoose.Types.ObjectId(userId);
    const { currentStartDate: start, currentEndDate: end, previousStartDate, previousEndDate } = parsePeriod(period, offset, zone);

    const [current, previous, breakdown, biggestExpenseRows, firstTxn, currentNetWorth, activeDays, spendDays, streakAtEnd] = await Promise.all([
        flowTotals(oid, { start, end }, rule),
        flowTotals(oid, { start: previousStartDate, end: previousEndDate }, rule),
        categoryBreakdown(userId, start, end, rule),
        Transaction.aggregate([
            // Everyday spending only: a trip is one Trips line in the review's categories, and
            // its AirBnB isn't the period's biggest purchase in the sense this answers. Under
            // 2.8.6 a closed trip is one expense and can be the biggest.
            ...rowsFor(rule, everydayMatch(rule, { userId: oid, type: "expense", occurredAt: { $gte: start, $lt: end } })),
            { $sort: { amount: -1 } },
            { $limit: 1 },
            { $project: { title: 1, amount: 1, occurredAt: 1 } },
        ]),
        Transaction.findOne({ userId: oid }).sort({ occurredAt: 1 }).select("occurredAt").lean(),
        netWorthNow(oid),
        activeDayCount(oid, zone, start, end, rule),
        spendByDay(oid, { start, end }, zone, rule),
        loggingStreak(oid, zone, new Date(end.getTime() - 1)),
    ]);

    const income = current.income;
    const expenses = current.expense;
    const saved = income - expenses;

    const categorySlices = breakdown.slices;
    const totalCategorySpend = categorySlices.reduce((sum, c) => sum + c.total, 0);
    // `share` is computed over every slice, not just the five sent; it is absent on Trips.
    const categories = categorySlices.slice(0, 5).map((c) => ({
        categoryId: c.categoryId,
        name: c.name,
        total: c.total,
        pct: totalCategorySpend > 0 ? Math.round((c.total / totalCategorySpend) * 100) : 0,
        ...(c.share !== undefined ? { share: c.share } : {}),
        // Trips expands to the trips closed in the period (2.8.6 only).
        ...(rule?.entries && c.categoryId === TRIPS_CATEGORY && c.children ? { children: c.children } : {}),
    }));
    // Everything after the fifth as one row, so the shares add up (gaps row 209). Its own field,
    // so the apps before 2.8.8 keep showing five rows. Trips' share is absent without
    // `trips=entries`, where it isn't part of the everyday shares either.
    const rest = categorySlices.slice(5);
    const other = rest.length === 0 ? null : {
        total: rest.reduce((sum, c) => sum + c.total, 0),
        share: Math.round(rest.reduce((sum, c) => sum + (c.share ?? 0), 0) * 10) / 10,
        count: rest.length,
    };

    const biggestExpense = biggestExpenseRows[0]
        ? { title: biggestExpenseRows[0].title as string, amount: biggestExpenseRows[0].amount as number, occurredAt: new Date(biggestExpenseRows[0].occurredAt).toISOString() }
        : null;

    const totalDays = wholeDays(start, end, zone);

    // Net worth only for a month, and only as far back as the account's own history
    // reaches — see netWorthAtBoundaries. A week barely moves it and has no weekly
    // reconstruction to draw on.
    let netWorth: ReviewPayload["netWorth"] = null;
    if (period === "month") {
        if (firstTxn) {
            const [previousTotal, total] = await netWorthAtBoundaries(oid, zone, currentNetWorth, firstTxn.occurredAt, [start, end]);
            if (previousTotal !== null && total !== null) {
                netWorth = { total, previousTotal };
            }
        }
    }

    const [contributionRows, bills] = await Promise.all([
        GoalContributionLog.aggregate<{ _id: mongoose.Types.ObjectId; total: number }>([
            { $match: { userId: oid, createdAt: { $gte: start, $lt: end } } },
            { $group: { _id: "$goalId", total: { $sum: "$amount" } } },
        ]),
        billsInPeriod(oid, zone, start, end),
    ]);

    const goalNames = contributionRows.length > 0
        ? new Map((await Goal.find({ _id: { $in: contributionRows.map((r) => r._id) } }).select("name").lean())
            .map((g) => [String(g._id), g.name]))
        : new Map<string, string>();

    const goals = contributionRows
        .map((r) => ({ goalId: String(r._id), name: goalNames.get(String(r._id)) ?? "Goal", contributed: r.total }))
        .sort((a, b) => b.contributed - a.contributed);

    // Investments this period — contributed (transfers in), portfolio change (net of the
    // value-updates), and the holding that gained most. Null when there are no investments.
    const investmentAccounts = await Account.find({ userId: oid, type: "investment", isArchived: false }).select("name").lean();
    let investments: ReviewPayload["investments"] = null;
    if (investmentAccounts.length > 0) {
        const invIds = investmentAccounts.map((a) => a._id);
        const nameById = new Map(investmentAccounts.map((a) => [String(a._id), a.name]));
        const [contribRows, adjRows] = await Promise.all([
            Transaction.aggregate<{ _id: null; total: number }>([
                { $match: { userId: oid, type: "transfer", toAccount: { $in: invIds }, occurredAt: { $gte: start, $lt: end } } },
                { $group: { _id: null, total: { $sum: "$amount" } } },
            ]),
            Transaction.aggregate<{ _id: mongoose.Types.ObjectId; total: number }>([
                { $match: { userId: oid, type: { $in: ["positiveAdjustment", "negativeAdjustment"] }, account: { $in: invIds }, occurredAt: { $gte: start, $lt: end } } },
                { $group: { _id: "$account", total: { $sum: { $cond: [{ $eq: ["$type", "positiveAdjustment"] }, "$amount", { $multiply: ["$amount", -1] }] } } } },
            ]),
        ]);
        const gainer = adjRows.filter((r) => r.total > 0).sort((a, b) => b.total - a.total)[0];
        investments = {
            contributed: contribRows[0]?.total ?? 0,
            portfolioChange: adjRows.reduce((s, r) => s + r.total, 0),
            biggestGainer: gainer ? { name: nameById.get(String(gainer._id)) ?? "Investment", amount: gainer.total } : null,
        };
    }

    const timeline = await buildTimeline(userId, zone, period, start, end, saved, rule);

    return {
        period,
        offset,
        periodLabel: period === "month"
            ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: zone }).format(start)
            : weekLabel(start, end, zone),
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
        verdict: composeVerdict(saved, previous.income - previous.expense),
        income,
        expenses,
        tripExpenses: current.tripExpense,
        saved,
        previousIncome: previous.income,
        previousExpenses: previous.expense,
        previousTripExpenses: previous.tripExpense,
        previousSaved: previous.income - previous.expense,
        categories,
        uncategorised: breakdown.uncategorised,
        other,
        biggestExpense,
        timeline,
        habits: { streakAtEnd, activeDays, totalDays, noSpendDays: noSpendDays(totalDays, spendDayKeys(spendDays).size) },
        netWorth,
        goals,
        bills,
        investments,
    };
};
