// Which budget governs a category in a month (decision 4 a, 2.9.0). Pure, so the rule is
// tested on its own; budgetService runs it over the rows it reads.
//
// A one-month row for the month wins. Otherwise the repeating row with the latest start at or
// before the month that hasn't ended by it. Months are `YYYY-MM`, so they compare as strings.

export type BudgetRow = {
    category: unknown;
    month: string;
    limit: number;
    repeat?: boolean | null;
    endMonth?: string | null;
};

/** "month": a one-month budget. "repeating": a repeating budget. "override": a one-month
 *  budget in a month a repeating one also covers; `usualLimit` is the repeating one's. */
export type BudgetKind = "month" | "repeating" | "override";

export type Resolved<T extends BudgetRow> = { row: T; kind: BudgetKind; usualLimit?: number };

export const shiftMonth = (month: string, by: number): string => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + by, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const covers = (row: BudgetRow, month: string): boolean =>
    row.repeat === true
        ? row.month <= month && (row.endMonth == null || row.endMonth >= month)
        : row.month === month;

/** The repeating row covering `month`, if any: the latest start wins. */
export const coveringRepeat = <T extends BudgetRow>(rows: T[], month: string): T | undefined =>
    rows.filter((r) => r.repeat === true && covers(r, month)).sort((a, b) => (a.month < b.month ? 1 : -1))[0];

/** One entry per category that has a budget in `month`, in the order the rows came. */
export const resolveBudgets = <T extends BudgetRow>(rows: T[], month: string): Resolved<T>[] => {
    const byCategory = new Map<string, T[]>();
    for (const row of rows) {
        const key = String(row.category);
        byCategory.set(key, [...(byCategory.get(key) ?? []), row]);
    }
    const out: Resolved<T>[] = [];
    for (const list of byCategory.values()) {
        const single = list.find((r) => r.repeat !== true && r.month === month);
        const repeating = coveringRepeat(list, month);
        if (single) out.push(repeating ? { row: single, kind: "override", usualLimit: repeating.limit } : { row: single, kind: "month" });
        else if (repeating) out.push({ row: repeating, kind: "repeating" });
    }
    return out;
};

/** The Mongo filter for every row that could govern `month`. */
export const monthFilter = (month: string) => ({
    $or: [
        { month, repeat: { $ne: true } },
        { repeat: true, month: { $lte: month }, $and: [{ $or: [{ endMonth: null }, { endMonth: { $gte: month } }] }] },
    ],
});
