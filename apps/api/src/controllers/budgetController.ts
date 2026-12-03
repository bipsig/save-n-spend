import { Request, Response } from "express";
import Budget from "../models/Budget";
import type { Valid } from "../middleware/validate";
import { requireCategory } from "../services/ownership";
import { createBudgetSchemas, updateBudgetSchemas, listBudgetsSchemas, deleteBudgetSchemas } from "../schemas/budgetSchema";
import { budgetProgress } from "../services/budgetService";
import { covers, resolveBudgets, shiftMonth } from "../services/budgetMath";
import { applyMonth, applyOnward, stopFrom } from "../services/budgetWrites";
import { resolveZone } from "../utils/userZone";
import { monthLabelInZone } from "../utils/timezone";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { notFound } from "../utils/messages";
import { toDTO } from "../utils/dto";
import * as reply from "../utils/response";
import { changedSince, ifMatch, unchangedFilter } from "../utils/precondition";

export const listBudgets = async (req: Request, res: Response): Promise<void> => {
    const { query: { month } } = req.valid as Valid<typeof listBudgetsSchemas>;

    // The spend rollup lives in services/budgetService: the alert that fires when a
    // transaction crosses a limit has to arrive at the same figure this screen shows.
    const { items } = await budgetProgress(req.user!.userId, await resolveZone(req), month);

    reply.ok(res, items.map(({ budget, ...rest }) => ({ budget: toDTO(budget), ...rest })), "Budgets fetched");
}

const DUPLICATE = "a budget for this category this month";

export const createBudget = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createBudgetSchemas>;
    const userId = req.user!.userId;

    await requireCategory(userId, body.category, { kind: "expense", live: true });

    try {
        // In a transaction so a sent Idempotency-Key is recorded with the budget (utils/inTransaction).
        const savedBudget = await inTransaction(async (session) => {
            const rows = await Budget.find({ userId, category: body.category }).session(session);
            if (resolveBudgets(rows, body.month).length) throw AppError.duplicate(DUPLICATE);
            const [saved] = await Budget.create([{
                userId,
                category: body.category,
                month: body.month,
                limit: body.limit,
                repeat: body.repeat ?? false,
                endMonth: null,
            }], { session });
            return saved;
        });
        reply.created(res, toDTO(savedBudget), "Budget created");
    }
    catch (err) {
        // The unique index is the check for two at once.
        if ((err as { code?: number }).code === 11000) throw AppError.duplicate(DUPLICATE);
        throw err;
    }
}

const currentMonth = async (req: Request) => monthLabelInZone(new Date(), await resolveZone(req));

export const updateBudget = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, body } = req.valid as Valid<typeof updateBudgetSchemas>;
    const since = ifMatch(req);
    const userId = req.user!.userId;
    const mine = { _id: id, userId };
    const now = await currentMonth(req);

    const budget = await inTransaction(async (session) => {
        const row = await Budget.findOne({ ...mine, ...unchangedFilter(since) }).session(session);
        if (!row) {
            if (since && await Budget.exists(mine).session(session)) throw changedSince();
            throw AppError.notFound(notFound("budget"));
        }
        if (body.scope === "month") return applyMonth(userId, row.category, body.month!, body.limit, session);
        if (body.scope === "onward") return applyOnward(userId, row.category, body.month!, body.limit, session);
        // No scope (2.8.9): a one-month row changes as before; a repeating one from this month on.
        // A row that doesn't reach this month (one that ended, or starts later) changes in place.
        if (row.repeat === true && covers(row, now)) return applyOnward(userId, row.category, now, body.limit, session);
        return (await Budget.findOneAndUpdate({ _id: row._id }, { limit: body.limit }, { new: true, session }))!;
    });

    reply.ok(res, toDTO(budget), "Budget updated");
}

export const deleteBudget = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, query } = req.valid as Valid<typeof deleteBudgetSchemas>;
    const userId = req.user!.userId;
    const now = await currentMonth(req);

    await inTransaction(async (session) => {
        const row = await Budget.findOne({ _id: id, userId }).session(session);
        if (!row) throw AppError.notFound(notFound("budget"));
        if (query.scope === "onward") return stopFrom(userId, row.category, query.month!, session);
        // No scope (2.8.9): a repeating budget that reaches this month stops from it.
        if (row.repeat === true && covers(row, now) && row.month < now) {
            row.endMonth = shiftMonth(now, -1);
            await row.save({ session });
            return;
        }
        await Budget.deleteOne({ _id: row._id }, { session });
    });

    reply.ok(res, null, "Budget deleted");
}
