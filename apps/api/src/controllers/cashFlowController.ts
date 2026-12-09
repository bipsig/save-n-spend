import { Request, Response } from "express";
import Account from "../models/Account";
import ExpectedIncome from "../models/ExpectedIncome";
import type { Valid } from "../middleware/validate";
import { cashFlowSchemas, createIncomeSchemas, incomeIdSchemas, updateIncomeSchemas } from "../schemas/cashFlowSchema";
import * as reply from "../utils/response";
import { resolveZone } from "../utils/userZone";
import { getCashFlow } from "../services/cashFlowService";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { notFound } from "../utils/messages";
import { toDTO, toDTOs } from "../utils/dto";
import { isSpendable } from "../services/accountGroups";

export const cashFlow = async (req: Request, res: Response): Promise<void> => {
    const { query: { oneOffs } } = req.valid as Valid<typeof cashFlowSchemas>;
    const zone = await resolveZone(req);
    const payload = await getCashFlow(req.user!.userId, zone, new Date(), { oneOffs: oneOffs !== "0" });
    reply.ok(res, payload, "Cash flow fetched");
};

const NOT_COUNTED = "Expected income can only go into a bank, cash or wallet account";

// Yours, live, and one cash flow counts (verify-2.9.0 X3): income into a card, a person or a
// holding would never reach the balance it projects.
const requireAccount = async (userId: string, account: string | null | undefined): Promise<void> => {
    if (!account) return;
    const found = await Account.findOne({ _id: account, userId, isArchived: false }).select("type").lean();
    if (!found) throw AppError.invalidReference("account", "The account it goes to", "accounts");
    if (!isSpendable(found.type)) throw new AppError(400, NOT_COUNTED, { code: "invalid_input", issues: [{ path: "account", message: NOT_COUNTED }] });
};

const DUPLICATE = "an expected income for this suggestion";

export const listIncome = async (req: Request, res: Response): Promise<void> => {
    const rows = await ExpectedIncome.find({ userId: req.user!.userId }).sort({ createdAt: 1 }).lean();
    reply.ok(res, toDTOs(rows), "Expected income fetched");
};

export const createIncome = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createIncomeSchemas>;
    const userId = req.user!.userId;
    await requireAccount(userId, body.account);
    // In a transaction so a sent Idempotency-Key is recorded with the row (utils/inTransaction).
    const saved = await inTransaction(async (session) => {
        if (body.patternKey && await ExpectedIncome.exists({ userId, patternKey: body.patternKey }).session(session)) {
            throw AppError.duplicate(DUPLICATE);
        }
        const [row] = await ExpectedIncome.create([{
            userId,
            name: body.name,
            amount: body.amount,
            anchorDay: body.anchorDay,
            account: body.account ?? null,
            patternKey: body.patternKey ?? null,
        }], { session });
        return row;
    }).catch((err: unknown) => {
        // The unique index is the check for two at once.
        if ((err as { code?: number }).code === 11000) throw AppError.duplicate(DUPLICATE);
        throw err;
    });
    reply.created(res, toDTO(saved), "Expected income saved");
};

export const updateIncome = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, body } = req.valid as Valid<typeof updateIncomeSchemas>;
    const userId = req.user!.userId;
    await requireAccount(userId, body.account);
    const saved = await inTransaction(async (session) => {
        const row = await ExpectedIncome.findOneAndUpdate({ _id: id, userId }, { $set: body }, { new: true, session });
        if (!row) throw AppError.notFound(notFound("expected income"));
        return row;
    });
    reply.ok(res, toDTO(saved), "Expected income updated");
};

export const deleteIncome = async (req: Request, res: Response): Promise<void> => {
    const { params: { id } } = req.valid as Valid<typeof incomeIdSchemas>;
    await inTransaction(async (session) => {
        const gone = await ExpectedIncome.findOneAndDelete({ _id: id, userId: req.user!.userId }, { session });
        if (!gone) throw AppError.notFound(notFound("expected income"));
    });
    reply.noContent(res, "Expected income removed");
};
