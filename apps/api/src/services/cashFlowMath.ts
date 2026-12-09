import type { CashFlowDay, CashFlowItem, CashFlowPayload, CashFlowTotals } from "@save-n-spend/types";
import {
    addDaysInZone,
    addMonthsInZone,
    dayKeyInZone,
    startOfDayInZone,
    startOfMonthInZone,
} from "../utils/timezone";
import { billState, stepDueDay, withBillDays } from "./billService";

// The day-by-day projection behind the cash-flow calendar. Pure, so it can be tested:
// the service gathers today's liquid balance, the bills, the expected income and the
// typical daily spend, and this lays them out from today to the end of next month.
//
//   balance(day) = balance(day − 1) + income − bills − dailySpend
//
// Today carries its items but not a day of typical spending — part of it has already
// happened and is in the starting balance. An item with `counted: false` (paid from a card,
// or income into an investment) is on its day but left out of the balance and the totals.

export type ProjectionBill = {
    id: string;
    name: string;
    amount: number;
    dueDate: Date;
    dueDay?: string | null;
    dueDayAt?: Date | null;
    anchorDay?: number | null;
    status: "pending" | "paid";
    recurring: boolean;
    frequency?: "monthly" | "yearly";
    toInvestment?: string | null;
    pausedAt?: Date | null;
    /** False when it's paid from an account cash flow doesn't count. Absent: counted. */
    counted?: boolean;
    accountName?: string | null;
};

export type ProjectionIncome = {
    key: string;
    title: string;
    amount: number;
    lastAt: Date;
    occurrences: number;
};

/** An income the user said to expect monthly. */
export type ProjectionExpected = {
    id: string;
    name: string;
    amount: number;
    anchorDay: number;
    counted: boolean;
    accountName?: string | null;
    /** normalizeTitle(name): how an income that came in is recognised. */
    matchKey: string;
};

/** An income that already came in: normalizeTitle(title), paise, zone-local day. */
export type ArrivedIncome = { matchKey: string; amount: number; day: string };

/** Expected income this many days late still counts as coming (put on today) rather than
 *  skipped to next month — salary a couple of days late is normal. */
const LATE_INCOME_GRACE_DAYS = 7;
const DAY_MS = 86_400_000;
/** An expected income counts as in for its month when one with the same name, within this
 *  share of its amount, came in from ARRIVED_BEFORE days before its day to ARRIVED_AFTER after. */
const ARRIVED_TOLERANCE = 0.2;
const ARRIVED_BEFORE = 10;
const ARRIVED_AFTER = 20;

const dayIndex = (key: string): number =>
    Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / DAY_MS;

/** Last day of next month, in the zone. The calendar pages through this month and next. */
export const horizonEnd = (now: Date, zone: string): Date =>
    addDaysInZone(addMonthsInZone(startOfMonthInZone(now, zone), zone, 2), zone, -1);

/** An expected income's days from last month to `endKey`: its anchor day, or the month's last
 *  day when the month is shorter. */
export const expectedDays = (anchorDay: number, todayKey: string, endKey: string): string[] => {
    const out: string[] = [];
    for (let n = -1; ; n++) {
        const key = stepDueDay(`${todayKey.slice(0, 7)}-01`, anchorDay, "monthly", n);
        if (key > endKey) return out;
        out.push(key);
    }
};

export type Projection = CashFlowPayload & {
    firstBelowZero: { date: string; balance: number } | null;
    totals: CashFlowTotals;
};

export const projectCashFlow = (input: {
    now: Date;
    zone: string;
    startBalance: number;
    dailySpend: number;
    bills: ProjectionBill[];
    income: ProjectionIncome[];
    expected?: ProjectionExpected[];
    arrived?: ArrivedIncome[];
    /** The part of dailySpend that is one-offs, for `totals.oneOffs`. */
    oneOffPerDay?: number;
}): Projection => {
    const { now, zone, startBalance, dailySpend } = input;
    const todayKey = dayKeyInZone(now, zone);
    const endKey = dayKeyInZone(horizonEnd(now, zone), zone);

    const itemsByDay = new Map<string, CashFlowItem[]>();
    const place = (key: string, item: CashFlowItem): void => {
        if (key > endKey) return;
        const list = itemsByDay.get(key);
        if (list) list.push(item);
        else itemsByDay.set(key, [item]);
    };

    for (const bill of input.bills) {
        // Only a one-off is ever stored as paid; a recurring bill's due date rolls forward.
        if (bill.status === "paid") continue;
        const read = withBillDays(bill, zone);
        const { dueDay, anchorDay } = read;
        const state = billState({ ...read, lastPaidAt: null }, now, zone);
        if (state.paused) continue;
        const base: CashFlowItem = {
            kind: bill.toInvestment ? "sip" : "bill",
            name: bill.name,
            amount: bill.amount,
            billId: bill.id,
            counted: bill.counted ?? true,
            ...(bill.accountName ? { accountName: bill.accountName } : {}),
        };
        // Already past due and unpaid: it still has to be paid, so it lands today.
        if (state.status === "overdue") {
            place(todayKey, { ...base, overdue: true });
            if (!bill.recurring) continue;
        }
        if (!bill.recurring) {
            place(dueDay, base);
            continue;
        }
        // Every occurrence is stepped from the anchor day, never from a clamped one, so a bill
        // on the 31st is due 28 Feb and then 31 Mar. Overdue ones are on today already.
        for (let n = state.status === "overdue" ? 1 : 0; ; n++) {
            const key = stepDueDay(dueDay, anchorDay, bill.frequency, n);
            if (key > endKey) break;
            if (key >= todayKey) place(key, base);
        }
    }

    const today = dayIndex(todayKey);
    // Each income that came in settles one month only.
    const used = new Set<ArrivedIncome>();
    for (const exp of input.expected ?? []) {
        const item: CashFlowItem = {
            kind: "income",
            name: exp.name,
            amount: exp.amount,
            expectedIncomeId: exp.id,
            counted: exp.counted,
            ...(exp.accountName ? { accountName: exp.accountName } : {}),
        };
        for (const key of expectedDays(exp.anchorDay, todayKey, endKey)) {
            const at = dayIndex(key);
            const arrival = (input.arrived ?? []).find((a) => !used.has(a)
                && a.matchKey === exp.matchKey
                && Math.abs(a.amount - exp.amount) <= exp.amount * ARRIVED_TOLERANCE
                && dayIndex(a.day) >= at - ARRIVED_BEFORE
                && dayIndex(a.day) <= at + ARRIVED_AFTER);
            if (arrival) {
                used.add(arrival);
                continue;
            }
            if (key < todayKey) {
                if (today - at <= LATE_INCOME_GRACE_DAYS) place(todayKey, item);
                continue;
            }
            place(key, item);
        }
    }

    for (const inc of input.income) {
        const item: CashFlowItem = {
            kind: "income",
            name: inc.title,
            amount: inc.amount,
            patternKey: inc.key,
            basedOnMonths: inc.occurrences,
            counted: true,
        };
        for (let n = 1; ; n++) {
            const at = addMonthsInZone(inc.lastAt, zone, n);
            const key = dayKeyInZone(at, zone);
            if (key > endKey) break;
            if (key < todayKey) {
                const lateDays = (startOfDayInZone(now, zone).getTime() - startOfDayInZone(at, zone).getTime()) / DAY_MS;
                // Due recently but not in yet — still expected, today. Any older and it
                // was skipped; the next month's occurrence is the one that counts.
                if (lateDays <= LATE_INCOME_GRACE_DAYS) place(todayKey, item);
                continue;
            }
            place(key, item);
        }
    }

    const days: CashFlowDay[] = [];
    const totals: CashFlowTotals = { income: 0, bills: 0, sips: 0, everyday: 0, oneOffs: 0 };
    let balance = startBalance;
    let lowest: { date: string; balance: number } | null = null;
    let firstBelowZero: { date: string; balance: number } | null = null;
    for (let cursor = startOfDayInZone(now, zone), i = 0; ; cursor = addDaysInZone(cursor, zone, 1), i++) {
        const key = dayKeyInZone(cursor, zone);
        if (key > endKey) break;
        const items = itemsByDay.get(key) ?? [];
        if (i > 0) {
            balance -= dailySpend;
            totals.everyday += dailySpend;
            totals.oneOffs += input.oneOffPerDay ?? 0;
        }
        for (const item of items) {
            if (item.counted === false) continue;
            balance += item.kind === "income" ? item.amount : -item.amount;
            totals[item.kind === "income" ? "income" : item.kind === "sip" ? "sips" : "bills"] += item.amount;
        }
        days.push({ date: key, items, balance });
        if (!lowest || balance < lowest.balance) lowest = { date: key, balance };
        if (!firstBelowZero && balance < 0) firstBelowZero = { date: key, balance };
    }

    return {
        startBalance,
        dailySpend,
        days,
        lowest: lowest ?? { date: todayKey, balance: startBalance },
        endBalance: balance,
        firstBelowZero,
        totals,
    };
};
