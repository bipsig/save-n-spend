import mongoose from "mongoose";
import Account from "../models/Account";
import Transaction from "../models/Transaction";
import { monthRange } from "../utils/monthRange";
import type { InvestmentsPayload, InvestmentHolding, InvestmentReport, PortfolioTrend } from "@save-n-spend/types";
import { holdingLedger, portfolioTrend, type HoldingRecords } from "./investmentHistoryMath";
import { annualReturnOf, holdingFlows, type Flow } from "./investmentMath";
import { START_DAY, dayStart, recordDay } from "../utils/calendarDays";
import { storeMissingDays } from "./storedDays";

// Everything the Investments hub needs, in one place. An investment is an account of type
// "investment"; funding it is a transfer IN, redeeming is a transfer OUT, and a revaluation
// is a pos/neg adjustment on it (see the balance-sync endpoint). So:
//   invested = Σ transfers in − Σ transfers out   (net contributions / cost basis)
//   current  = the account's stored balance
//   gain     = current − invested                 (= Σ of its adjustments)
// Nothing here needs market data — every figure is user-entered.
export const getInvestments = async (userId: string, zone: string): Promise<InvestmentsPayload> => {
    const oid = new mongoose.Types.ObjectId(userId);

    const accounts = await Account.find({ userId: oid, type: "investment", isArchived: false })
        .sort({ order: 1, createdAt: 1 })
        .lean();
    await storeMissingDays(Account, START_DAY, accounts, zone);

    if (accounts.length === 0) {
        return {
            holdings: [],
            totals: { invested: 0, current: 0, gain: 0, annualReturn: null, annualReturnStatus: "unavailable" },
            allocation: [],
            thisMonth: { contributed: 0, portfolioChange: 0, income: 0 },
        };
    }

    const ids = accounts.map((a) => a._id);
    const { start, next } = monthRange(zone);

    const [transfers, adjRows, monthIn, monthAdj, monthIncome] = await Promise.all([
        // Dated, not summed: the yearly return needs when each contribution and redemption
        // happened, not just how much.
        Transaction.find({ userId: oid, type: "transfer", $or: [{ toAccount: { $in: ids } }, { account: { $in: ids } }] })
            .select("amount account toAccount occurredAt")
            .lean(),
        Transaction.aggregate<{ _id: mongoose.Types.ObjectId; last: Date }>([
            { $match: { userId: oid, type: { $in: ["positiveAdjustment", "negativeAdjustment"] }, account: { $in: ids } } },
            { $group: { _id: "$account", last: { $max: "$occurredAt" } } },
        ]),
        Transaction.aggregate<{ _id: null; total: number }>([
            { $match: { userId: oid, type: "transfer", toAccount: { $in: ids }, occurredAt: { $gte: start, $lt: next } } },
            { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
        Transaction.aggregate<{ _id: null; total: number }>([
            { $match: { userId: oid, type: { $in: ["positiveAdjustment", "negativeAdjustment"] }, account: { $in: ids }, occurredAt: { $gte: start, $lt: next } } },
            { $group: { _id: null, total: { $sum: { $cond: [{ $eq: ["$type", "positiveAdjustment"] }, "$amount", { $multiply: ["$amount", -1] }] } } } },
        ]),
        // Income logged this month — the denominator for "what share did I invest". Not
        // scoped to the investment accounts: it's income into any account.
        Transaction.aggregate<{ _id: null; total: number }>([
            { $match: { userId: oid, type: "income", occurredAt: { $gte: start, $lt: next } } },
            { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
    ]);

    const inBy = new Map<string, Flow[]>();
    const outBy = new Map<string, Flow[]>();
    const push = (map: Map<string, Flow[]>, key: string, flow: Flow) => {
        const list = map.get(key);
        if (list) list.push(flow);
        else map.set(key, [flow]);
    };
    for (const t of transfers) {
        const flow = { amount: t.amount, at: new Date(t.occurredAt) };
        if (t.toAccount) push(inBy, String(t.toAccount), flow);
        push(outBy, String(t.account), flow);
    }
    const sum = (flows: Flow[] | undefined) => (flows ?? []).reduce((s, f) => s + f.amount, 0);
    const now = new Date();
    // Every holding's dated flows, for the portfolio figure. A holding with value but no
    // date for its opening amount makes the combined figure unknowable, not just smaller.
    const portfolioFlows: Flow[] = [];
    let portfolioComplete = true;
    const lastBy = new Map(adjRows.map((r) => [String(r._id), r.last]));

    const holdings: InvestmentHolding[] = accounts.map((a) => {
        const key = String(a._id);
        // The opening balance is the holding's initial cost basis (money already invested
        // when you started tracking it), not a gain — so it counts toward `invested`
        // alongside later contributions, minus anything redeemed.
        const contributions = inBy.get(key) ?? [];
        const redemptions = outBy.get(key) ?? [];
        const invested = a.startingBalance + sum(contributions) - sum(redemptions);
        const current = a.balance;
        const last = lastBy.get(key);
        const sinceDay = recordDay(a, START_DAY, zone);
        const investedSince = sinceDay ? dayStart(sinceDay, zone) : null;
        const flows = holdingFlows({
            startingBalance: a.startingBalance,
            investedSince,
            investedHow: a.investedHow ?? null,
            createdAt: new Date((a as unknown as { createdAt: Date }).createdAt),
            contributions,
            redemptions,
            current,
            now,
        });
        if (flows) portfolioFlows.push(...flows);
        else if (current > 0) portfolioComplete = false;
        return {
            accountId: key,
            name: a.name,
            icon: a.icon,
            color: a.color,
            kind: a.investmentKind ?? "Other",
            invested,
            current,
            gain: current - invested,
            lastUpdatedAt: last ? new Date(last).toISOString() : null,
            investedSince: investedSince ? investedSince.toISOString() : null,
            investedHow: a.investedHow ?? null,
            ...annualReturnOf(flows, now),
        };
    });

    const sums = holdings.reduce(
        (acc, h) => ({ invested: acc.invested + h.invested, current: acc.current + h.current, gain: acc.gain + h.gain }),
        { invested: 0, current: 0, gain: 0 },
    );
    const totals = { ...sums, ...annualReturnOf(portfolioComplete ? portfolioFlows : null, now) };

    const byKind = new Map<string, number>();
    for (const h of holdings) byKind.set(h.kind, (byKind.get(h.kind) ?? 0) + h.current);
    const allocation = [...byKind]
        .map(([kind, current]) => ({ kind, current }))
        .sort((a, b) => b.current - a.current);

    const thisMonth = {
        contributed: monthIn[0]?.total ?? 0,
        portfolioChange: monthAdj[0]?.total ?? 0,
        income: monthIncome[0]?.total ?? 0,
    };

    return { holdings, totals, allocation, thisMonth };
};

// One holding's full ledger — contributions, redemptions, AND value-updates. The general
// transactions feed drops adjustments (they aren't spending), so it can't show the value
// changes that are the whole point of a holding's history; this returns them. Every row, because
// the app sums them for what's invested (gaps row 131).
// shortcut: no paging; a monthly SIP is 12 rows a year, so page it if a holding nears ~5,000 rows.
export const getInvestmentHistory = async (userId: string, accountId: string) => {
    const oid = new mongoose.Types.ObjectId(userId);
    const aid = new mongoose.Types.ObjectId(accountId);
    return Transaction.find({ userId: oid, $or: [{ account: aid }, { toAccount: aid }] })
        .sort({ occurredAt: -1 })
        .lean();
};

// What the history maths reads: each holding with its dated money moves and value updates.
const loadHoldingRecords = async (userId: string): Promise<HoldingRecords[]> => {
    const oid = new mongoose.Types.ObjectId(userId);
    const accounts = await Account.find({ userId: oid, type: "investment", isArchived: false })
        .sort({ order: 1, createdAt: 1 })
        .lean();
    if (accounts.length === 0) return [];

    const ids = accounts.map((a) => a._id);
    const txns = await Transaction.find({
        userId: oid,
        $or: [
            { type: "transfer", $or: [{ toAccount: { $in: ids } }, { account: { $in: ids } }] },
            { type: { $in: ["positiveAdjustment", "negativeAdjustment"] }, account: { $in: ids } },
        ],
    }).select("type amount account toAccount occurredAt").lean();

    const records = new Map<string, HoldingRecords>(accounts.map((a) => [String(a._id), {
        id: String(a._id),
        name: a.name,
        icon: a.icon,
        color: a.color,
        startingBalance: a.startingBalance,
        balance: a.balance,
        createdAt: new Date((a as unknown as { createdAt: Date }).createdAt),
        flows: [],
        updates: [],
    }]));
    for (const t of txns) {
        const at = new Date(t.occurredAt);
        if (t.type === "transfer") {
            records.get(String(t.toAccount))?.flows.push({ at, amount: t.amount });
            records.get(String(t.account))?.flows.push({ at, amount: -t.amount });
        } else {
            records.get(String(t.account))?.updates.push({ at, amount: t.type === "positiveAdjustment" ? t.amount : -t.amount });
        }
    }
    return [...records.values()];
};

// Month-end history of every holding, worked out on read from the transfers and value updates
// already stored — nothing is saved for it.
export const getInvestmentTrend = async (userId: string, zone: string): Promise<PortfolioTrend> =>
    portfolioTrend(await loadHoldingRecords(userId), zone, new Date());

// The exported statement's data in one read: the hub's figures, the month-end history, and every
// entry on every holding. The app picks the scope and period; it never needs a second request.
export const getInvestmentReport = async (userId: string, zone: string): Promise<InvestmentReport> => {
    const [summary, records] = await Promise.all([getInvestments(userId, zone), loadHoldingRecords(userId)]);
    return {
        asOf: new Date().toISOString(),
        holdings: summary.holdings,
        totals: summary.totals,
        allocation: summary.allocation,
        trend: portfolioTrend(records, zone, new Date()),
        ledger: records.flatMap(holdingLedger).sort((a, b) => a.at.localeCompare(b.at)),
    };
};
