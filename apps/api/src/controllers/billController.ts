import { Request, Response } from "express";
import type { ClientSession } from "mongoose";
import { AppError } from "../utils/AppError";
import type { Valid } from "../middleware/validate";
import { billProblems, createBillSchemas, updateBillSchemas, listBillsSchemas, payBillSchemas, billIdSchemas, skipBillSchemas } from "../schemas/billSchema";
import Bill from "../models/Bill";
import { keepsCategory, requireCategory } from "../services/ownership";
import * as reply from '../utils/response';
import Account from "../models/Account";
import Transaction from "../models/Transaction";
import { applyEffects } from "../services/transactionService";
import { afterExpenseCommitted } from "../services/budgetAlertService";
import User from "../models/User";
import { normalizeZone } from "../utils/timezone";
import { userPrefs } from "../utils/userZone";
import { advanceFields, billDayUpdate, billState, dueDayFields, withBillDays } from "../services/billService";
import { storeMissingDays } from "../services/storedDays";
import { BILL_DAY, writtenDay } from "../utils/calendarDays";
import type { IBill } from "../models/Bill";
import { inTransaction } from "../utils/inTransaction";
import { conflict, notFound } from "../utils/messages";
import { toDTO, toDTOs } from "../utils/dto";
import { changedSince, ifMatch, requireUnchanged, unchangedFilter } from "../utils/precondition";

// The zone-local period arithmetic these handlers run on lives in services/billService,
// because the reminder job has to reach exactly the same verdict about a bill as this
// screen does.

const ALREADY_PAID = conflict("This bill is already paid for this period");
const HOLDING_GONE = conflict("This bill's holding isn't there any more", "Edit the bill to pick another");

/** Each reference the body names must be one of the user's live records of the right kind.
 *  An edit that keeps the bill's category (the sheet sends it back) is not re-checked, so a
 *  bill filed under a category archived since stays editable. */
const checkReferences = async (
    userId: string,
    body: { category?: string | null; account?: string; toInvestment?: string | null },
    before?: { category?: unknown },
): Promise<void> => {
    if (body.category && !keepsCategory(before?.category, body.category)) {
        await requireCategory(userId, body.category, { kind: "expense", live: true });
    }
    if (body.account && !(await Account.exists({ _id: body.account, userId, isArchived: false }))) {
        throw AppError.invalidReference("account", "Account", "accounts");
    }
    if (body.toInvestment && !(await Account.exists({ _id: body.toInvestment, userId, type: "investment", isArchived: false }))) {
        throw AppError.invalidReference("toInvestment", "Investment", "holdings");
    }
};

/** The account's zone and bill reminder lead, in one read: whether a bill is payable early
 *  depends on the lead, as its reminders do (services/billService.billState). */
const billPrefs = async (req: Request): Promise<{ zone: string; lead: number | null }> => {
    const prefs = await userPrefs(req);
    return { zone: normalizeZone(prefs.timeZone), lead: prefs.notifications?.billReminderLead ?? null };
};

const rejectProblems = (problems: { path: string; message: string }[]): void => {
    if (problems.length) throw new AppError(400, problems[0].message, { code: "invalid_input", issues: problems });
};

export const listBills = async (req: Request, res: Response): Promise<void> => {
    const { query: { status } } = req.valid as Valid<typeof listBillsSchemas>;

    const stored = await Bill.find({ userId: req.user?.userId }).sort({ dueDate: 1 }).lean();

    const { zone, lead } = await billPrefs(req);
    const now = new Date();
    await storeMissingDays(Bill, BILL_DAY, stored, zone);

    const bills = stored.map((b) => withBillDays(b, zone)).sort((a, b) => a.dueDay.localeCompare(b.dueDay));
    const result = bills.flatMap((bill) => {
        const state = billState(bill, now, zone, lead);
        return state.listed ? [{ ...bill, status: state.status, settled: state.settled }] : [];
    });

    // Filtered on the status shown, not the stored one: a recurring bill is never stored as
    // paid, and "overdue" is never stored at all.
    reply.ok(res, toDTOs(status ? result.filter((b) => b.status === status) : result), "Bills fetched");
}

/** A written bill as replied: its days read as every reader does, and whether it is settled now. */
const billReply = (doc: IBill, zone: string, lead: number | null) => {
    const bill = withBillDays(doc.toObject(), zone);
    return toDTO({ ...bill, settled: billState(bill, new Date(), zone, lead).settled });
};

export const createBill = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof createBillSchemas>;

    await checkReferences(req.user!.userId, body);
    const { zone, lead } = await billPrefs(req);

    // In a transaction so a sent Idempotency-Key is recorded with the bill (utils/inTransaction).
    const [bill] = await inTransaction((session) => Bill.create([{
        userId: req.user?.userId,
        ...body,
        ...dueDayFields(body.dueDate, zone),
        // Nothing settled yet: payable from today, even when due next month (billService.billState).
        settledDue: null,
    }], { session }));

    reply.created(res, billReply(bill, zone, lead), "Bill created");
}

export const updateBill = async (req: Request, res: Response): Promise<void> => {
    const { params: { id }, body } = req.valid as Valid<typeof updateBillSchemas>;
    const userId = req.user!.userId;

    const since = ifMatch(req);
    const existing = await Bill.findOne({ _id: id, userId }).lean();
    if (!existing) {
        throw AppError.notFound(notFound("bill"));
    }
    requireUnchanged(existing, since);

    rejectProblems(billProblems({ ...existing, ...body }));
    await checkReferences(userId, body, existing);

    // Pointing a paused SIP at a live holding (checked above), or making it a plain bill, resumes it.
    const resume = existing.pausedAt && "toInvestment" in body && String(body.toInvestment ?? "") !== String(existing.toInvestment ?? "");
    const { zone, lead } = await billPrefs(req);
    // The sheet sends the due day back on every edit: only a different day is a new anchor, so
    // renaming a bill on the 31st that is due 28 Feb keeps it on the 31st. The day is written
    // on every edit, the same one included (gaps row 231).
    const { dueDate, ...rest } = body;
    const read = withBillDays(existing, zone);
    const moved = dueDate !== undefined && writtenDay(dueDate, zone) !== read.dueDay;
    const days = billDayUpdate(existing, moved ? { ...read, ...dueDayFields(dueDate!, zone) } : read, zone);
    const bill = await Bill.findOneAndUpdate(
        { _id: id, userId, ...unchangedFilter(since) },
        { ...days, $set: { ...rest, ...days.$set, ...(resume ? { pausedAt: null } : {}) } },
        { new: true },
    );

    if (!bill) {
        if (since && await Bill.exists({ _id: id, userId })) throw changedSince();
        throw AppError.notFound(notFound("bill"));
    }

    reply.ok(res, billReply(bill, zone, lead), "Bill updated");
}

export const deleteBill = async (req: Request, res: Response): Promise<void> => {
    const { params: { id } } = req.valid as Valid<typeof billIdSchemas>;

    const bill = await Bill.findOneAndDelete({
        _id: id,
        userId: req.user?.userId
    });

    if (!bill) {
        throw AppError.notFound(notFound("bill"));
    }

    reply.ok(res, null, "Bill deleted");
}

/** The account a payment comes out of: the one picked, else the bill's, else the default. */
const accountToCharge = async (userId: string, chosen: string | undefined, billAccount: unknown, session: ClientSession) => {
    const live = (id: unknown) => Account.findOne({ _id: id, userId, isArchived: false }).session(session);

    if (chosen) {
        const account = await live(chosen);
        if (!account) throw AppError.invalidReference("account", "Account", "accounts");
        return account;
    }
    const own = billAccount ? await live(billAccount) : null;
    if (own) return own;

    const user = await User.findById(userId).select("prefs.defaultAccount").session(session).lean();
    const fallback = user?.prefs?.defaultAccount ? await live(user.prefs.defaultAccount) : null;
    if (!fallback) throw AppError.badRequest("Pick an account to pay this bill from");
    return fallback;
};

export const markBillPaid = async (req: Request, res: Response): Promise<void> => {
    const { params: { id: billId }, body: { account: chosenAccount } } = req.valid as Valid<typeof payBillSchemas>;
    const userId = req.user!.userId;

    // Read once, outside the transaction, on purpose: this copy is the claim below. If MongoDB
    // retries the transaction, the retry must still claim the period THIS request saw, never
    // one a racing request has just advanced to (that would pay an overdue bill twice).
    const seen = await Bill.findOne({ _id: billId, userId }).lean();

    if (!seen) {
        throw AppError.notFound(notFound("bill"));
    }

    const { zone, lead } = await billPrefs(req);
    const read = withBillDays(seen, zone);

    const state = billState(read, new Date(), zone, lead);
    if (state.paused) throw AppError.conflict(HOLDING_GONE);
    if (state.settled) throw AppError.conflict(ALREADY_PAID);

    const settledBill = await inTransaction(async (session) => {
        const account = await accountToCharge(userId, chosenAccount, seen.account, session);

        // A SIP bill funds an investment: marking it done moves money INTO that holding as a
        // transfer, not an expense, so it never hits the spending charts. Re-checked here (not
        // just at create) in case the holding was archived since.
        let investmentId: unknown = null;
        if (seen.toInvestment) {
            const investment = await Account.findOne({ _id: seen.toInvestment, userId, type: "investment", isArchived: false }).session(session);
            if (!investment) throw AppError.conflict(HOLDING_GONE);
            investmentId = investment._id;
        }

        // Claim the bill BEFORE moving any money. For a one-off the key is status "pending";
        // for a recurring bill it is the due date read above, which this same update advances,
        // so a second request racing this one matches nothing and the whole transaction rolls
        // back before any row is written.
        const now = new Date();
        const claimed = seen.recurring
            ? await Bill.findOneAndUpdate(
                { _id: seen._id, userId, dueDate: seen.dueDate },
                { ...advanceFields(read, zone), lastPaidAt: now },
                { session, new: true },
            )
            : await Bill.findOneAndUpdate(
                { _id: seen._id, userId, status: "pending" },
                { status: "paid", lastPaidAt: now },
                { session, new: true },
            );

        if (!claimed) {
            throw AppError.conflict(ALREADY_PAID);
        }

        // Tagged with the occurrence it settles, so Review can count it in its own period after
        // `lastPaidAt` has moved on to a later payment (gaps row 44).
        const paid = { billId: seen._id, billDueDay: read.dueDay };
        const [transaction] = await Transaction.create([
            investmentId
                ? {
                    userId,
                    type: "transfer",
                    amount: seen.amount,
                    account: account._id,
                    toAccount: investmentId,
                    occurredAt: now,
                    ...paid
                }
                : {
                    userId,
                    type: "expense",
                    amount: seen.amount,
                    account: account._id,
                    category: seen.category,
                    title: seen.name,
                    occurredAt: now,
                    ...paid
                }
        ], { session });

        await applyEffects(transaction, "add", session);

        return { claimed, transaction };
    });

    // A paid bill is a categorised expense like any other (a SIP's transfer is ignored).
    await afterExpenseCommitted(userId, settledBill.transaction);

    reply.ok(res, billReply(settledBill.claimed, zone, lead), "Bill paid");
}

export const skipBill = async (req: Request, res: Response): Promise<void> => {
    const { params: { id: billId } } = req.valid as Valid<typeof skipBillSchemas>;
    const userId = req.user!.userId;

    const seen = await Bill.findOne({ _id: billId, userId }).lean();

    if (!seen) {
        throw AppError.notFound(notFound("bill"));
    }

    if (!seen.recurring) {
        throw AppError.conflict(conflict("Only recurring bills can be skipped"));
    }
    if (seen.pausedAt) throw AppError.conflict(HOLDING_GONE);

    const { zone, lead } = await billPrefs(req);
    const read = withBillDays(seen, zone);

    if (billState(read, new Date(), zone, lead).settled) {
        throw AppError.conflict(ALREADY_PAID);
    }

    // Conditional on the due date read above, as pay is: a pay or skip racing this one has
    // already moved it, so this matches nothing instead of advancing a second period.
    const bill = await inTransaction(async (session) => {
        const advanced = await Bill.findOneAndUpdate(
            { _id: seen._id, userId, dueDate: seen.dueDate },
            advanceFields(read, zone),
            { new: true, session },
        );
        if (!advanced) throw AppError.conflict(ALREADY_PAID);
        return advanced;
    });

    reply.ok(res, billReply(bill, zone, lead), "Bill skipped");
}
