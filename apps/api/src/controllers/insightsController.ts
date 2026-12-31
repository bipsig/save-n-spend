import { Request, Response } from "express";
import type { Valid } from "../middleware/validate";
import { categoryInsightsSchemas, insightsSchemas } from "../schemas/insightsSchema";
import * as reply from "../utils/response";
import Category from "../models/Category";
import Transaction from "../models/Transaction";

import mongoose from "mongoose";
import { resolveZone } from "../utils/userZone";
import { soFar } from "../services/figures";
import { AppError } from "../utils/AppError";
import { notFound } from "../utils/messages";
import { rowsFor, tripRule } from "../services/tripEntries";
import {
    breakdownCategories, buildCategoryCompare, categoryBreakdown, getAccountBreakDown, getAverageSpend, getIncomeVsExpense, getTopCategory, getTrend, parsePeriod,
} from "../services/insightsService";

// GET /insights?period=week|month|year
//
// Every window, bucket and day count below is cut in the user's zone. UTC buckets under
// locally-grouped rows put a spend on one bar and under a different heading, and the sum of
// the bars stops matching the total above them.

export const getInsights = async (req: Request, res: Response): Promise<void> => {

    const { query: { period, offset, trips } } = req.valid as Valid<typeof insightsSchemas>;
    const zone = await resolveZone(req);
    const rule = tripRule(trips, zone);
    const userId = req.user!.userId;

    const { currentStartDate, currentEndDate, previousStartDate, previousEndDate } = parsePeriod(period, offset, zone);

    // The running period's figures stop at the end of today, as its trend does (figures.soFar).
    const until = soFar(currentEndDate, zone);
    const counted = { userId: new mongoose.Types.ObjectId(req.user!.userId), type: { $in: ["expense", "income"] }, occurredAt: { $gte: currentStartDate, $lt: until } };
    const categories = await breakdownCategories(userId);
    const [trend, previousTrend, incomeVsExpense, { slices: byCategory, uncategorised }, { slices: previousByCategory }, byAccount, averageCurrent, averagePrevious, txnCount, entryCount] = await Promise.all([
        getTrend(currentStartDate, currentEndDate, period, zone, userId, { tripPart: true, rule }),
        // Not stopped early — that period is over. The client compares the two by bucket index,
        // which is what makes a 28-day February line up against a 31-day January.
        getTrend(previousStartDate, previousEndDate, period, zone, userId, { tripPart: true, rule }),
        getIncomeVsExpense(currentStartDate, until, period, zone, userId, rule),
        categoryBreakdown(userId, currentStartDate, until, rule, categories),
        categoryBreakdown(userId, previousStartDate, previousEndDate, rule, categories),
        getAccountBreakDown(currentStartDate, until, userId, rule),
        getAverageSpend(currentStartDate, until, zone, userId, rule),
        getAverageSpend(previousStartDate, previousEndDate, zone, userId, rule),
        Transaction.countDocuments(counted),
        // One trip = one transaction: everyday rows plus the trips closed in the period.
        rule.entries
            ? Transaction.aggregate<{ n: number }>([...rowsFor(rule, counted), { $count: "n" }]).then((rows) => rows[0]?.n ?? 0)
            : undefined,
    ]);
    const categoryCompare = buildCategoryCompare(byCategory, previousByCategory);
    const topCategory = getTopCategory(byCategory);

    reply.ok(res, { period, timeZone: zone, periodStart: currentStartDate, periodEnd: currentEndDate, trend, previousTrend, incomeVsExpense, byCategory, uncategorised, categoryCompare, byAccount, avgDailySpendCurrent: averageCurrent.all, avgDailySpendPrevious: averagePrevious.all, avgDailyEverydaySpendCurrent: averageCurrent.everyday, avgDailyEverydaySpendPrevious: averagePrevious.everyday, topCategory, txnCount, ...(entryCount !== undefined ? { entryCount } : {}) }, "Insights fetched");
}

/**
 * GET /insights/category/:id?period=&offset=
 *
 * One category over the same window the breakdown was showing. Every figure is ROLLED UP —
 * the category plus its children — so the total here is the number on the row that led to it.
 * `children` is the split behind it.
 */
export const getCategoryInsights = async (req: Request, res: Response): Promise<void> => {
    const { params: { id: categoryId }, query: { period, offset, trips } } = req.valid as Valid<typeof categoryInsightsSchemas>;
    const zone = await resolveZone(req);
    const userId = req.user!.userId;

    const { currentStartDate, currentEndDate, previousStartDate, previousEndDate } = parsePeriod(period, offset, zone);

    // Archived is allowed through: a window in the past can be all spend on a category the
    // user has since retired, and the row in the breakdown that led here still exists.
    const category = await Category.findOne({
        _id: categoryId,
        userId: req.user?.userId
    }).select("_id name parent").lean();

    if (!category) {
        throw AppError.notFound(notFound("category"));
    }

    const children = category.parent
        ? []
        : await Category.find({ userId: req.user?.userId, parent: category._id }).select("_id name").lean();

    // A sub-category's own detail rolls up nothing, since the tree is only two deep.
    const scope = [category._id, ...children.map((c) => c._id)];
    const childNames = new Map(children.map((c) => [c._id.toString(), c.name]));

    const spendByCategory = async (startTime: Date, endTime: Date) => Transaction.aggregate([
        {
            $match: {
                userId: new mongoose.Types.ObjectId(req.user!.userId),
                type: "expense",
                category: { $in: scope },
                tripId: null,
                occurredAt: { $gte: startTime, $lt: endTime }
            }
        },
        {
            $group: {
                _id: "$category",
                total: { $sum: "$amount" },
                count: { $sum: 1 }
            }
        }
    ]);

    const until = soFar(currentEndDate, zone);
    const currentRows = await spendByCategory(currentStartDate, until);
    const previousRows = await spendByCategory(previousStartDate, previousEndDate);

    const total = currentRows.reduce((sum, row) => sum + row.total, 0);
    const previousTotal = previousRows.reduce((sum, row) => sum + row.total, 0);
    const txnCount = currentRows.reduce((sum, row) => sum + row.count, 0);

    const childSlices = currentRows
        .filter((row) => row._id && row._id.toString() !== category._id.toString())
        .map((row) => ({
            categoryId: row._id.toString(),
            name: childNames.get(row._id.toString()) ?? "Uncategorised",
            total: row.total
        }))
        .sort((a, b) => b.total - a.total);

    // Under `trips=entries`, `shareOfSpend` is over all spending with each closed trip as one
    // entry, the base the breakdown's shares use; the category's own figures never hold trips.
    const allSpend = await Transaction.aggregate([
        ...rowsFor(tripRule(trips, zone), {
            userId: new mongoose.Types.ObjectId(req.user!.userId),
            type: "expense",
            occurredAt: { $gte: currentStartDate, $lt: until }
        }),
        { $group: { _id: null, total: { $sum: "$amount" }, everyday: { $sum: { $cond: [{ $gt: ["$tripId", null] }, 0, "$amount"] } } } }
    ]);

    const windowSpend = allSpend[0]?.total ?? 0;
    const everydaySpend = allSpend[0]?.everyday ?? 0;
    const trend = await getTrend(currentStartDate, currentEndDate, period, zone, userId, { categoryIds: scope });

    const parent = category.parent
        ? await Category.findById(category.parent).select("name").lean()
        : null;

    reply.ok(res, {
        categoryId: category._id.toString(),
        name: category.name,
        ...(parent?.name ? { parentName: parent.name } : {}),
        period,
        timeZone: zone,
        periodStart: currentStartDate,
        periodEnd: currentEndDate,
        total,
        previousTotal,
        shareOfSpend: windowSpend > 0 ? (total / windowSpend) * 100 : 0,
        // The category's rows are everyday rows, so this is the share the breakdown shows.
        shareOfEverydaySpend: everydaySpend > 0 ? (total / everydaySpend) * 100 : 0,
        txnCount,
        trend,
        children: childSlices
    }, "Category insights fetched");
}
