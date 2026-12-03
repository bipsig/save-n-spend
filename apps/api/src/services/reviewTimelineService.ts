import { Request } from "express";
import mongoose from "mongoose";
import Transaction from "../models/Transaction";
import Bill from "../models/Bill";
import Goal from "../models/Goal";
import GoalContributionLog from "../models/GoalContributionLog";
import HighlightLog from "../models/HighlightLog";
import { daysLate, withBillDays } from "./billService";
import { bestWorstWeek } from "./reviewMath";
import { getTrend } from "../controllers/insightsController";
import { formatAmount } from "../utils/money";
import { dayBoundsFromKeyInZone } from "../utils/timezone";
import type { ReviewMoment } from "@save-n-spend/types";
import { everydayMatch, rowsFor, type TripRule } from "./tripEntries";

// Assembles whatever of these is real for the period into a dated, sorted list — some
// periods will have only two or three moments, which is expected: this only ever reports
// what actually happened, never pads a quiet period out to look eventful.

const HIGHLIGHT_LIMIT = 5;
const SEVERITY_KIND: Record<string, ReviewMoment["kind"]> = {
    urgent: "warn",
    warning: "warn",
    win: "win",
    notice: "neutral",
};

export const buildTimeline = async (
    userId: string,
    zone: string,
    period: "week" | "month",
    start: Date,
    end: Date,
    saved: number,
    req: Request,
    rule?: TripRule,
): Promise<ReviewMoment[]> => {
    const oid = new mongoose.Types.ObjectId(userId);
    const moments: ReviewMoment[] = [];

    const [biggestExpense, highlightRows, lateBills, contributions] = await Promise.all([
        Transaction.aggregate([
            // Everyday only, the same expense as the review's own `biggestExpense` (D21): trip
            // spending is the review's Trips line.
            ...rowsFor(rule, everydayMatch(rule, { userId: oid, type: "expense", occurredAt: { $gte: start, $lt: end } })),
            { $sort: { amount: -1 } },
            { $limit: 1 },
            { $project: { title: 1, amount: 1, occurredAt: 1 } },
        ]),
        HighlightLog.find({ userId: oid, createdAt: { $gte: start, $lt: end } })
            .sort({ materiality: -1 })
            .limit(HIGHLIGHT_LIMIT)
            .select("title severity createdAt")
            .lean(),
        Bill.find({ userId: oid, recurring: { $ne: true }, lastPaidAt: { $gte: start, $lt: end } })
            .select("name dueDate dueDay dueDayAt lastPaidAt")
            .lean(),
        GoalContributionLog.find({ userId: oid, createdAt: { $gte: start, $lt: end } })
            .sort({ amount: -1 })
            .limit(1)
            .lean(),
    ]);

    if (biggestExpense[0]) {
        const { title, amount, occurredAt } = biggestExpense[0];
        moments.push({
            date: new Date(occurredAt).toISOString(),
            kind: "neutral",
            text: `Biggest expense of the period: ${title ?? "an expense"}, ${formatAmount(amount)}`,
        });
    }

    for (const row of highlightRows) {
        moments.push({
            date: new Date(row.createdAt).toISOString(),
            kind: SEVERITY_KIND[row.severity] ?? "neutral",
            text: row.title,
        });
    }

    for (const bill of lateBills.map((b) => withBillDays(b, zone))) {
        if (!bill.lastPaidAt) continue;
        const late = daysLate(bill.dueDate, bill.lastPaidAt, zone);
        if (late <= 0) continue;
        moments.push({
            date: new Date(bill.lastPaidAt).toISOString(),
            kind: "warn",
            text: `${bill.name} was paid ${late} day${late === 1 ? "" : "s"} late`,
        });
    }

    if (contributions[0]) {
        const goal = await Goal.findById(contributions[0].goalId).select("name").lean();
        if (goal) {
            moments.push({
                date: new Date(contributions[0].createdAt).toISOString(),
                kind: "win",
                text: `${formatAmount(contributions[0].amount)} added to ${goal.name}`,
            });
        }
    }

    // A month's own daily buckets, from the same aggregate /insights runs for its trend chart,
    // everyday spending only: "₹X spent" means spending without trips (D21). Not run for a
    // week: there's nothing to sub-divide a single week into.
    if (period === "month") {
        const daily = await getTrend(start, end, "month", zone, req, { everyday: true, rule });
        const standout = bestWorstWeek(daily);
        if (standout) {
            moments.push({
                // The week's first day is a day key: its midnight in the zone, not UTC midnight,
                // which is the day before west of UTC (gaps row 235).
                date: dayBoundsFromKeyInZone(standout.startDate, zone).start.toISOString(),
                kind: standout.kind === "low" ? "win" : "warn",
                text: standout.kind === "low"
                    ? `Your lightest week this period — ${formatAmount(standout.total)} spent`
                    : `Your heaviest week this period — ${formatAmount(standout.total)} spent`,
            });
        }
    }

    moments.push({
        // `end` is the next period's first instant: the last one of this period is the day it closes.
        date: new Date(end.getTime() - 1).toISOString(),
        kind: saved >= 0 ? "win" : "neutral",
        text: `Period closes: ${formatAmount(saved)} saved`,
    });

    return moments.sort((a, b) => a.date.localeCompare(b.date));
};
