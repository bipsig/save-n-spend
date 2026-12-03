import { z } from "./z";
import { month, objectId, positiveMoney } from "./fields";

const budgetId = z.object({ id: objectId("Budget") });

export const listBudgetsSchemas = { query: z.object({ month: month.optional() }) };

export const createBudgetSchemas = {
    body: z.object({
        category: objectId("Category", "categories"),
        month,
        limit: positiveMoney,
        // Absent (every app before 2.9.0): a one-month budget, as before.
        repeat: z.boolean().optional(),
    }).strict(),
};

// `scope` and `month` come together: "month" changes that month only, "onward" that month and
// every later one. Without them (2.8.9) a repeating budget changes from this month on.
export const updateBudgetSchemas = {
    params: budgetId,
    body: z.object({
        limit: positiveMoney,
        scope: z.enum(["month", "onward"]).optional(),
        month: month.optional(),
    }).strict().refine((b) => (b.scope === undefined) === (b.month === undefined), { path: ["scope"], message: "Send scope and month together" }),
};

// DELETE takes them in the query: "onward" stops the budget from that month.
export const deleteBudgetSchemas = {
    params: budgetId,
    query: z.object({ scope: z.literal("onward").optional(), month: month.optional() })
        .refine((q) => (q.scope === undefined) === (q.month === undefined), { path: ["scope"], message: "Send scope and month together" }),
};

export const budgetIdSchemas = { params: budgetId };
