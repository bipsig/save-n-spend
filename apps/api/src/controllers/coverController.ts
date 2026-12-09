import { Request, Response } from "express";
import type { Valid } from "../middleware/validate";
import Transaction, { type ITransaction } from "../models/Transaction";
import { markReturnedRequest, transactionIdRequest } from "../schemas/transactionSchema";
import { applyEffects, requireLiveAccounts } from "../services/transactionService";
import { coverOrder, coverState } from "../services/coverMath";
import { refundsCategory } from "../services/refunds";
import { AppError } from "../utils/AppError";
import { inTransaction } from "../utils/inTransaction";
import { conflict, notFound } from "../utils/messages";
import { toDTO } from "../utils/dto";
import * as reply from "../utils/response";
import { resolveZone } from "../utils/userZone";
import { dayKeyInZone, instantInZone } from "../utils/timezone";
import { OWN_TYPES } from "../constants";

// Returns and warranties (2.9.0, design 4): marking a purchase returned with its refund in one
// transaction, taking that back, and the Warranties & returns list.

const missing = () => AppError.notFound(notFound("transaction"));
const ONLY_PURCHASE = conflict("Only a purchase can be returned");
const TRIP_ROW = conflict("This is part of a trip expense", "Change it from the trip");
const ALREADY = conflict("This purchase is already marked returned");
const NOT_RETURNED = conflict("This purchase isn't marked returned");

const NOT_OWN = "A refund can only go back to a bank, cash, wallet or card account";

const invalid = (path: string, message: string) => new AppError(400, message, { code: "invalid_input", issues: [{ path, message }] });

/** The refund's moment: now when it is today, else noon of that day in the zone. */
const refundMoment = (day: string, zone: string, now: Date): Date => {
    if (day === dayKeyInZone(now, zone)) return now;
    const [y, m, d] = day.split("-").map(Number);
    return instantInZone(zone, y, m, d, 12);
};

export const markReturned = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, body: { returnedOn, refund } } = req.valid as Valid<typeof markReturnedRequest>;
    const userId = req.user!.userId;
    const zone = await resolveZone(req);
    const now = new Date();

    const saved = await inTransaction(async (session) => {
        const row = await Transaction.findOne({ _id: id, userId }).session(session);
        if (!row) throw missing();
        if (row.tripExpenseId || row.tripId) throw AppError.conflict(TRIP_ROW);
        if (row.type !== "expense" || row.refundOf) throw AppError.conflict(ONLY_PURCHASE);
        if (row.returnedOn) throw AppError.conflict(ALREADY);
        if (returnedOn < dayKeyInZone(row.occurredAt, zone)) throw invalid("returnedOn", "Returned on can't be before the purchase");
        if (returnedOn > dayKeyInZone(now, zone)) throw invalid("returnedOn", "Returned on can't be after today");
        if (refund && refund.amount > row.amount) throw invalid("refund.amount", "The refund can't be more than the price");

        let refundId = null;
        if (refund) {
            const found = await requireLiveAccounts(userId, [{ path: "refund.account", id: refund.account, label: "The account it goes back to", things: "accounts" }], session);
            // Your own money only (verify-2.9.0 X3): a refund into a holding would move its value.
            if (!(OWN_TYPES as readonly string[]).includes(found.get(refund.account.toLowerCase())!.type)) throw invalid("refund.account", NOT_OWN);
            const [made] = await Transaction.create([{
                userId,
                type: "income",
                amount: refund.amount,
                account: refund.account,
                category: await refundsCategory(userId, session),
                title: `Refund · ${row.title ?? "Purchase"}`,
                occurredAt: refundMoment(returnedOn, zone, now),
                refundOf: row._id,
            }], { session });
            await applyEffects(made, "add", session);
            refundId = made._id;
        }
        // Conditional on the state read above, so two marks at once can't both land.
        const marked = await Transaction.findOneAndUpdate(
            { _id: row._id, userId, returnedOn: row.returnedOn ?? null },
            { $set: { returnedOn, refundId } },
            { session, new: true },
        );
        if (!marked) throw AppError.conflict(ALREADY);
        return marked;
    });

    reply.ok(res, toDTO(saved), "Marked returned");
};

/** Undo, and "Not returned" later: the mark and the refund both go. */
export const undoReturned = async (req: Request, res: Response): Promise<void> => {
    const { params: { id } } = req.valid as Valid<typeof transactionIdRequest>;
    const userId = req.user!.userId;

    const saved = await inTransaction(async (session) => {
        const row = await Transaction.findOne({ _id: id, userId }).session(session);
        if (!row) throw missing();
        if (!row.returnedOn) throw AppError.conflict(NOT_RETURNED);
        if (row.refundId) {
            const gone = await Transaction.findOneAndDelete({ _id: row.refundId, userId }, { session });
            if (gone) await applyEffects(gone, "revert", session);
        }
        const cleared = await Transaction.findOneAndUpdate(
            { _id: row._id, userId, returnedOn: row.returnedOn },
            { $set: { returnedOn: null, refundId: null } },
            { session, new: true },
        );
        if (!cleared) throw AppError.conflict(NOT_RETURNED);
        return cleared;
    });

    reply.ok(res, toDTO(saved), "Not returned");
};

const COVER_FIELDS = "type title amount account category occurredAt returnBy warrantyUntil returnedOn refundId";

/** GET /cover: purchases with a return or warranty date, in Lapsing soon, Covered and Expired. */
export const listCover = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.userId;
    const zone = await resolveZone(req);
    const today = dayKeyInZone(new Date(), zone);
    const rows = await Transaction.find({
        userId,
        type: "expense",
        $or: [{ returnBy: { $type: "string" } }, { warrantyUntil: { $type: "string" } }, { returnedOn: { $type: "string" } }],
    }).select(COVER_FIELDS).lean<ITransaction[]>();

    const items = rows.flatMap((row) => {
        const state = coverState(row, today);
        return state ? [{ ...state, transaction: toDTO(row) }] : [];
    }).sort(coverOrder);
    const of = (group: string) => items.filter((i) => i.group === group).map(({ group: _g, ...rest }) => rest);
    reply.ok(res, { today, soon: of("soon"), covered: of("covered"), expired: of("expired") }, "Cover fetched");
};
