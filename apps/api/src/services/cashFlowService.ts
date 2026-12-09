import mongoose from "mongoose";
import Account from "../models/Account";
import Bill from "../models/Bill";
import ExpectedIncome from "../models/ExpectedIncome";
import { projectCashFlow } from "./cashFlowMath";
import { isSpendable } from "./accountGroups";
import { everydaySpend, isDismissed, loadRecurringPatterns } from "./recurringService";
import { legacyNormalizeTitle, matchesBill, normalizeTitle, withoutMonthSuffix, type RecurringInput } from "./recurringMath";
import { addDaysInZone, dayKeyInZone, startOfDayInZone } from "../utils/timezone";
import { toDTO } from "../utils/dto";
import type { AccountType, CashFlowLastIncome, CashFlowLeftOut, CashFlowPayload, ExpectedIncome as ExpectedIncomeDTO } from "@save-n-spend/types";

/** "No income expected" offers the biggest income seen within this many days. */
const LAST_INCOME_DAYS = 45;
/** The sheet's prefill averages up to this many of the latest with the same name. */
const SUGGESTION_ROWS = 3;

const incomeKey = (title: string) => `income:${normalizeTitle(title)}`;

/** The income the "No income expected" card offers to expect monthly, or null. */
export const lastIncome = (
    rows: RecurringInput[],
    now: Date,
    zone: string,
    skip: (keys: { key: string; legacyKeys: string[] }) => boolean,
    /** Whether an expected income may go into this account; the prefill leaves any other unset. */
    canReceive: (account: string | null) => boolean,
): CashFlowLastIncome | null => {
    const since = addDaysInZone(startOfDayInZone(now, zone), zone, -LAST_INCOME_DAYS);
    const incomes = rows.filter((r) => r.type === "income" && r.occurredAt <= now).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    const recent = incomes.filter((r) => r.occurredAt >= since && !skip({ key: incomeKey(r.title), legacyKeys: [`income:${legacyNormalizeTitle(r.title)}`] }));
    if (recent.length === 0) return null;
    const pick = recent.reduce((best, r) => (r.amount > best.amount ? r : best), recent[0]);
    const key = incomeKey(pick.title);
    const same = incomes.filter((r) => incomeKey(r.title) === key).slice(-SUGGESTION_ROWS);
    const latestRow = same[same.length - 1];
    return {
        title: pick.title.trim(),
        amount: pick.amount,
        date: dayKeyInZone(pick.occurredAt, zone),
        latest: incomes[incomes.length - 1] === pick,
        key,
        suggestion: {
            name: withoutMonthSuffix(latestRow.title),
            amount: Math.round(same.reduce((s, r) => s + r.amount, 0) / same.length),
            anchorDay: Number(dayKeyInZone(latestRow.occurredAt, zone).slice(8)),
            account: canReceive(latestRow.account) ? latestRow.account : null,
            basedOn: same.map((r) => dayKeyInZone(r.occurredAt, zone)),
        },
    };
};

const leftOut = (accounts: { type: string; balance: number }[], type: string): CashFlowLeftOut => {
    // An account with nothing on it leaves nothing out.
    const of = accounts.filter((a) => a.type === type && a.balance !== 0);
    return { count: of.length, balance: of.reduce((s, a) => s + a.balance, 0) };
};

export const getCashFlow = async (
    userId: string,
    zone: string,
    now: Date = new Date(),
    { oneOffs = true }: { oneOffs?: boolean } = {},
): Promise<CashFlowPayload> => {
    const oid = new mongoose.Types.ObjectId(userId);

    const [accounts, bills, expectedRows, { patterns, billFacts, rows, dismissed }] = await Promise.all([
        Account.find({ userId: oid, isArchived: false }).select("name type balance").lean(),
        Bill.find({ userId: oid }).select("name amount account dueDate dueDay dueDayAt anchorDay status recurring frequency toInvestment pausedAt").lean(),
        ExpectedIncome.find({ userId: oid }).sort({ createdAt: 1 }).lean(),
        loadRecurringPatterns(oid, zone, now),
    ]);

    const byId = new Map(accounts.map((a) => [String(a._id), a]));
    // Unset: counted, as before 2.9.0. Set: counted only if it is a live bank, cash or wallet.
    const counts = (account: unknown): boolean => {
        if (!account) return true;
        const a = byId.get(String(account));
        return !!a && isSpendable(a.type);
    };
    const nameOf = (account: unknown): string | null => (account ? byId.get(String(account))?.name ?? null : null);

    const expected = expectedRows.map((e) => ({ ...e, matchKey: normalizeTitle(e.name), counted: counts(e.account) }));
    // A detected income the user already expects is placed once, from the expected one.
    const covered = (p: { key: string; title: string }) =>
        expected.some((e) => e.patternKey === p.key || e.matchKey === normalizeTitle(p.title));

    // Only expenses a bill already covers are taken out of the average — those get their own
    // day on the calendar. A recurring expense that isn't a bill has no day of its own, so it
    // has to stay in the average or it would vanish from the projection.
    const billed = new Set(patterns.filter((p) => p.kind === "expense" && matchesBill(p, billFacts)).map((p) => p.key));
    const spend = await everydaySpend(oid, zone, now, billed, bills.map((b) => b.name));
    const dailySpend = oneOffs ? spend.perDay : spend.regularPerDay;

    const projection = projectCashFlow({
        now,
        zone,
        startBalance: accounts.reduce((s, a) => s + (isSpendable(a.type) ? a.balance : 0), 0),
        dailySpend,
        oneOffPerDay: oneOffs ? spend.oneOffPerDay : 0,
        bills: bills.map((b) => ({
            id: String(b._id),
            name: b.name,
            amount: b.amount,
            dueDate: new Date(b.dueDate),
            dueDay: b.dueDay,
            dueDayAt: b.dueDayAt ?? null,
            anchorDay: b.anchorDay,
            status: b.status,
            recurring: b.recurring,
            frequency: b.frequency,
            toInvestment: b.toInvestment ? String(b.toInvestment) : null,
            pausedAt: b.pausedAt ?? null,
            counted: counts(b.account),
            accountName: nameOf(b.account),
        })),
        income: patterns
            .filter((p) => p.kind === "income" && !covered(p))
            .map((p) => ({ key: p.key, title: p.title, amount: p.amount, lastAt: p.lastAt, occurrences: p.occurrences })),
        expected: expected.map((e) => ({
            id: String(e._id), name: e.name, amount: e.amount, anchorDay: e.anchorDay, counted: e.counted, accountName: nameOf(e.account), matchKey: e.matchKey,
        })),
        arrived: rows
            .filter((r) => r.type === "income" && r.occurredAt <= now)
            .map((r) => ({ matchKey: normalizeTitle(r.title), amount: r.amount, day: dayKeyInZone(r.occurredAt, zone) })),
    });

    const counted = accounts
        .filter((a) => isSpendable(a.type))
        .map((a) => ({ _id: String(a._id), name: a.name, type: a.type as AccountType, balance: a.balance }))
        .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));

    return {
        ...projection,
        everyday: {
            regularPerDay: spend.regularPerDay,
            oneOffPerDay: spend.oneOffPerDay,
            days: spend.days,
            from: spend.from,
            regularCount: spend.regularCount,
            oneOffCount: spend.oneOffCount,
            threshold: spend.threshold,
            biggest: spend.biggest,
            oneOffsCounted: oneOffs,
        },
        income: {
            expected: expected.map(({ matchKey: _m, ...e }) => ({ ...(toDTO(e) as unknown as ExpectedIncomeDTO), counted: e.counted })),
            lastSeen: lastIncome(
                rows, now, zone,
                (keys) => isDismissed(dismissed, keys) || covered({ key: keys.key, title: keys.key.slice("income:".length) }),
                (account) => counted.some((a) => a._id === account),
            ),
        },
        accounts: {
            counted,
            left: { cards: leftOut(accounts, "credit_card"), investments: leftOut(accounts, "investment"), people: leftOut(accounts, "person") },
        },
    };
};
