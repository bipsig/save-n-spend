import mongoose from "mongoose";
import Budget, { type IBudget } from "../models/Budget";
import Category from "../models/Category";
import Transaction from "../models/Transaction";
import { monthRange } from "../utils/monthRange";
import { monthLabelInZone } from "../utils/timezone";
import { soFar } from "./figures";
import { monthFilter, resolveBudgets, type BudgetKind } from "./budgetMath";

// "What has been spent against each budget this month" — asked by the budgets screen,
// by the alert that fires when a transaction crosses a limit, and by the weekly digest.
// It lives here rather than in the controller because three callers computing it three
// ways is three chances for the number in a notification to disagree with the number on
// the screen the notification opens.

export type BudgetProgress = {
    /** The row that governs this month (budgetMath.resolveBudgets). */
    budget: IBudget;
    /** Paise spent in this budget's category, its children rolled in. */
    spent: number;
    kind: BudgetKind;
    usualLimit?: number;
};

/**
 * Every budget for one zone-local month, with its spend.
 *
 * Children roll into their parent, because a limit on "Food" is understood to cover "Groceries"
 * and "Dining out" beneath it. A budget set directly on a child is still counted on its own:
 * the rollup adds the children's spend to the parent's, it doesn't move it.
 */
export const budgetProgress = async (
    userId: string | mongoose.Types.ObjectId,
    zone: string,
    month?: string,
): Promise<{ label: string; items: BudgetProgress[] }> => {
    const { start, next, label } = monthRange(zone, month);

    const resolved = resolveBudgets(await Budget.find({ userId, ...monthFilter(label) }).sort({ createdAt: 1, _id: 1 }), label);

    // Most users have no budgets, and the alert path runs on every expense — so the
    // aggregation and the category scan are worth skipping outright.
    if (resolved.length === 0) {
        return { label, items: [] };
    }

    const categories = await Category.find({ userId }, { parent: 1, isArchived: 1 });

    // An archived category takes no more spending, so from the current month on its budget is
    // dropped rather than left as a limit nobody can spend (and Safe to spend would count).
    // Earlier months keep it as they were.
    const archived = label >= monthLabelInZone(new Date(), zone)
        ? new Set(categories.filter((c) => c.isArchived).map((c) => String(c._id)))
        : new Set<string>();
    const budgets = resolved.filter(({ row }) => !archived.has(String(row.category)));
    if (budgets.length === 0) {
        return { label, items: [] };
    }

    const spentByCategory = await Transaction.aggregate([
        {
            $match: {
                // The aggregation pipeline does no casting of its own, unlike `find`.
                userId: new mongoose.Types.ObjectId(String(userId)),
                type: "expense",
                // Trip spending counts against the trip's own budget, not the month's
                // categories — a holiday shouldn't blow the Food budget. (It still counts in
                // every total and the savings rate.) Matches a missing field too.
                tripId: null,
                // Spent so far: an entry dated later this month counts from its own day on.
                occurredAt: { $gte: start, $lt: soFar(next, zone) }
            }
        },
        { $group: { _id: "$category", total: { $sum: "$amount" } } }
    ]);

    const spentMap = new Map<string, number>(
        spentByCategory.map((row) => [String(row._id), row.total])
    );

    const childrenByParent = new Map<string, string[]>();
    for (const category of categories) {
        if (category.parent) {
            const parentId = String(category.parent);
            const children = childrenByParent.get(parentId) ?? [];
            children.push(String(category._id));
            childrenByParent.set(parentId, children);
        }
    }

    const items = budgets.map(({ row: budget, kind, usualLimit }) => {
        const categoryId = String(budget.category);
        const childIds = childrenByParent.get(categoryId) ?? [];
        const spent = (spentMap.get(categoryId) ?? 0)
            + childIds.reduce((sum, childId) => sum + (spentMap.get(childId) ?? 0), 0);

        return { budget, spent, kind, ...(usualLimit !== undefined ? { usualLimit } : {}) };
    });

    return { label, items };
}
