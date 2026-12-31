import mongoose from "mongoose";
import Account from "../models/Account";
import Transaction from "../models/Transaction";
import { monthRange } from "../utils/monthRange";
import type { InvestmentsPayload, InvestmentHolding, InvestmentReport, PortfolioTrend } from "@save-n-spend/types";
import { holdingLedger, portfolioTrend, type HoldingRecords } from "./investmentHistoryMath";
import { annualReturnOf, holdingFlows, type Flow } from "./investmentMath";
import { costBasis } from "./costBasis";
import { START_DAY, dayStart, recordDay } from "../utils/calendarDays";
import { storeMissingDays } from "./storedDays";

// Everything the Investments hub needs, in one place. An investment is an account of type
// "investment"; funding it is a transfer IN, redeeming is a transfer OUT, and a revaluation
// is a pos/neg adjustment on it (see the balance-sync endpoint). So:
//   invested     = the cost basis at average cost (`costBasis.ts`)
//   current      = the account's stored balance
//   gain         = current − invested             (the gain still in it)
//   realisedGain = what redemptions fetched over their cost
// Nothing here needs market data — every figure is user-entered.
/**
 * Every live holding and every record on one: transfers in and out, and value updates. One load
 * the hub's totals, the month-end history and the statement all work from (gaps row 116).
 */
const loadHoldings = async (userId: string) => {
    const oid = new mongoose.Types.ObjectId(userId);
    const accounts = await Account.find({ userId: oid, type: "investment", isArchived: false })
        .sort({ order: 1, createdAt: 1 })
        .lean();
    const ids = accounts.map((a) => a._id);
    const txns = accounts.length === 0 ? [] : await Transaction.find({
        userId: oid,
        $or: [
            { type: "transfer", $or: [{ toAccount: { $in: ids } }, { account: { $in: ids } }] },
            { type: { $in: ["positiveAdjustment", "negativeAdjustment"] }, account: { $in: ids } },
        ],
    }).select("type amount account toAccount occurredAt adjustmentReason").lean();
    return { accounts, txns };
};
type Holdings = Awaited<ReturnType<typeof loadHoldings>>;

export const getInvestments = async (userId: string, zone: string, loaded?: Holdings): Promise<InvestmentsPayload> => {
    const oid = new mongoose.Types.ObjectId(userId);

    const { accounts, txns } = loaded ?? await loadHoldings(userId);
    await storeMissingDays(Account, START_DAY, accounts, zone);

    if (accounts.length === 0) {
        return {
            holdings: [],
            totals: { invested: 0, current: 0, gain: 0, realisedGain: 0, annualReturn: null, annualReturnStatus: "unavailable" },
            allocation: [],
            thisMonth: { contributed: 0, portfolioChange: 0, income: 0 },
        };
    }

    const ids = new Set(accounts.map((a) => String(a._id)));
    const { start, next } = monthRange(zone);
    const inMonth = (at: Date) => at >= start && at < next;

    // Income logged this month — the denominator for "what share did I invest". Not scoped to
    // the investment accounts: it's income into any account.
    const monthIncome = await Transaction.aggregate<{ _id: null; total: number }>([
        { $match: { userId: oid, type: "income", occurredAt: { $gte: start, $lt: next } } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);

    // Dated, not summed: the yearly return needs when each contribution and redemption happened.
    const transfers = txns.filter((t) => t.type === "transfer");
    const updates = txns.filter((t) => t.type !== "transfer");
    const lastBy = new Map<string, Date>();
    for (const u of updates.filter((t) => t.adjustmentReason !== "correction")) {
        const key = String(u.account);
        const at = new Date(u.occurredAt);
        if (!lastBy.has(key) || at > lastBy.get(key)!) lastBy.set(key, at);
    }
    const monthIn = transfers
        .filter((t) => t.toAccount && ids.has(String(t.toAccount)) && inMonth(new Date(t.occurredAt)))
        .reduce((s, t) => s + t.amount, 0);
    const monthAdj = updates
        .filter((u) => inMonth(new Date(u.occurredAt)))
        .reduce((s, u) => s + (u.type === "positiveAdjustment" ? u.amount : -u.amount), 0);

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
    const records = new Map(holdingRecords({ accounts, txns }).map((r) => [r.id, r]));

    const holdings: InvestmentHolding[] = accounts.map((a) => {
        const key = String(a._id);
        // The opening balance is the holding's initial cost basis (money already invested
        // when you started tracking it), not a gain — so it counts toward `invested`
        // alongside later contributions, minus anything redeemed.
        const contributions = inBy.get(key) ?? [];
        const redemptions = outBy.get(key) ?? [];
        const { invested, realisedGain } = costBasis(records.get(key)!);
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
            zone,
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
            realisedGain,
            lastUpdatedAt: last ? new Date(last).toISOString() : null,
            investedSince: investedSince ? investedSince.toISOString() : null,
            investedHow: a.investedHow ?? null,
            ...annualReturnOf(flows, now),
        };
    });

    const sums = holdings.reduce(
        (acc, h) => ({ invested: acc.invested + h.invested, current: acc.current + h.current, gain: acc.gain + h.gain, realisedGain: acc.realisedGain + h.realisedGain }),
        { invested: 0, current: 0, gain: 0, realisedGain: 0 },
    );
    const totals = { ...sums, ...annualReturnOf(portfolioComplete ? portfolioFlows : null, now) };

    const byKind = new Map<string, number>();
    for (const h of holdings) byKind.set(h.kind, (byKind.get(h.kind) ?? 0) + h.current);
    const allocation = [...byKind]
        .map(([kind, current]) => ({ kind, current }))
        .sort((a, b) => b.current - a.current);

    const thisMonth = {
        contributed: monthIn,
        portfolioChange: monthAdj,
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
const holdingRecords = ({ accounts, txns }: Holdings): HoldingRecords[] => {
    if (accounts.length === 0) return [];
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
            records.get(String(t.account))?.updates.push({
                at,
                amount: t.type === "positiveAdjustment" ? t.amount : -t.amount,
                ...(t.adjustmentReason === "correction" ? { correction: true } : {}),
            });
        }
    }
    return [...records.values()];
};

// Month-end history of every holding, worked out on read from the transfers and value updates
// already stored — nothing is saved for it.
export const getInvestmentTrend = async (userId: string, zone: string): Promise<PortfolioTrend> =>
    portfolioTrend(holdingRecords(await loadHoldings(userId)), zone, new Date());

// The exported statement's data in one read: the hub's figures, the month-end history, and every
// entry on every holding. The app picks the scope and period; it never needs a second request.
export const getInvestmentReport = async (userId: string, zone: string): Promise<InvestmentReport> => {
    const loaded = await loadHoldings(userId);
    const summary = await getInvestments(userId, zone, loaded);
    const records = holdingRecords(loaded);
    return {
        asOf: new Date().toISOString(),
        holdings: summary.holdings,
        totals: summary.totals,
        allocation: summary.allocation,
        trend: portfolioTrend(records, zone, new Date()),
        ledger: records.flatMap(holdingLedger).sort((a, b) => a.at.localeCompare(b.at)),
    };
};
