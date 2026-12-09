import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectedDays, projectCashFlow, type ProjectionBill, type ProjectionExpected } from "./cashFlowMath";

const ZONE = "Asia/Kolkata";
// 20 Sep 2026, midday in India.
const NOW = new Date("2026-09-20T06:30:00Z");
const ist = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 6, 30));

const bill = (over: Partial<ProjectionBill>): ProjectionBill => ({
    id: "b1",
    name: "Rent",
    amount: 1_500_000,
    dueDate: ist(2026, 10, 3),
    status: "pending",
    recurring: true,
    frequency: "monthly",
    toInvestment: null,
    ...over,
});

const run = (over: Partial<Parameters<typeof projectCashFlow>[0]> = {}) =>
    projectCashFlow({ now: NOW, zone: ZONE, startBalance: 5_000_000, dailySpend: 0, bills: [], income: [], ...over });

const day = (payload: ReturnType<typeof run>, date: string) => payload.days.find((d) => d.date === date)!;

describe("projectCashFlow", () => {
    it("runs from today to the last day of next month", () => {
        const p = run();
        assert.equal(p.days[0].date, "2026-09-20");
        assert.equal(p.days[p.days.length - 1].date, "2026-10-31");
    });

    it("places a monthly bill on each due date in range", () => {
        const p = run({ bills: [bill({ dueDate: ist(2026, 9, 25) })] });
        assert.equal(day(p, "2026-09-25").items.length, 1);
        assert.equal(day(p, "2026-10-25").items.length, 1);
        assert.equal(p.endBalance, 5_000_000 - 2 * 1_500_000);
    });

    it("steps a month-end bill from its anchor day, never from a clamped day (gaps row 229)", () => {
        // On 20 Jan 2028 (a leap year), a bill on the 31st is due 31 Jan, 29 Feb, then 31 Mar.
        const at = new Date("2028-01-20T06:30:00Z");
        const p = projectCashFlow({ now: at, zone: ZONE, startBalance: 0, dailySpend: 0, income: [], bills: [bill({ dueDate: ist(2028, 1, 31), dueDay: "2028-01-31", anchorDay: 31 })] });
        assert.deepEqual(p.days.filter((d) => d.items.length).map((d) => d.date), ["2028-01-31", "2028-02-29"]);
        // Overdue since 29 Feb with the anchor on the 31st: today, then 31 Mar, not 29 Mar.
        const late = projectCashFlow({ now: new Date("2028-03-05T06:30:00Z"), zone: ZONE, startBalance: 0, dailySpend: 0, income: [], bills: [bill({ dueDate: ist(2028, 2, 29), dueDay: "2028-02-29", anchorDay: 31 })] });
        assert.deepEqual(late.days.filter((d) => d.items.length).map((d) => d.date), ["2028-03-05", "2028-03-31", "2028-04-30"]);
    });

    it("carries an overdue bill onto today, then continues monthly", () => {
        const p = run({ bills: [bill({ dueDate: ist(2026, 9, 10) })] });
        assert.equal(p.days[0].items[0].overdue, true);
        assert.equal(day(p, "2026-10-10").items.length, 1);
    });

    it("skips a paid one-off and marks a SIP bill as a SIP", () => {
        const p = run({ bills: [
            bill({ id: "paid", recurring: false, status: "paid" }),
            bill({ id: "sip", toInvestment: "inv1", dueDate: ist(2026, 10, 5) }),
        ] });
        const items = p.days.flatMap((d) => d.items);
        assert.equal(items.length, 1);
        assert.equal(items[0].kind, "sip");
    });

    it("expects income a month after it last arrived", () => {
        const p = run({ income: [{ key: "income:salary", title: "Salary", amount: 7_000_000, lastAt: ist(2026, 9, 1), occurrences: 5 }] });
        assert.equal(day(p, "2026-10-01").items[0].kind, "income");
        assert.equal(day(p, "2026-10-01").balance, 12_000_000);
    });

    it("still expects income that's a few days late — on today", () => {
        // Last arrived 15 Aug → expected 15 Sep, 5 days ago.
        const p = run({ income: [{ key: "k", title: "Salary", amount: 100, lastAt: ist(2026, 8, 15), occurrences: 4 }] });
        assert.equal(p.days[0].items.length, 1);
    });

    it("subtracts typical spending on every day but today", () => {
        const p = run({ dailySpend: 10_000 });
        assert.equal(p.days[0].balance, 5_000_000);
        assert.equal(p.days[1].balance, 4_990_000);
    });

    it("reports the lowest point", () => {
        const p = run({
            bills: [bill({ dueDate: ist(2026, 9, 28), amount: 4_800_000 })],
            income: [{ key: "k", title: "Salary", amount: 7_000_000, lastAt: ist(2026, 9, 1), occurrences: 5 }],
        });
        assert.equal(p.lowest.date, "2026-09-28");
        assert.equal(p.lowest.balance, 200_000);
    });
});

// 2.9.0 Cash flow (design 1.8): first day below zero, totals, expected income, card-paid bills.
describe("projectCashFlow — 2.9.0", () => {
    const expected = (over: Partial<ProjectionExpected> = {}): ProjectionExpected => ({
        id: "e1", name: "Payday Amazon", amount: 19_531_650, anchorDay: 28, counted: true, matchKey: "payday amazon", ...over,
    });
    const incomeDays = (p: ReturnType<typeof run>) => p.days.filter((d) => d.items.some((i) => i.kind === "income")).map((d) => d.date);
    const reconciles = (p: ReturnType<typeof run>) =>
        assert.equal(p.startBalance + p.totals.income - p.totals.bills - p.totals.sips - p.totals.everyday, p.endBalance);

    it("names the first day below zero, which is not the lowest when income comes back", () => {
        const p = run({
            startBalance: 100_000,
            dailySpend: 30_000,
            expected: [expected({ anchorDay: 30, amount: 5_000_000 })],
        });
        // 20 Sep: 1,000.00; 21 Sep 700.00; 22 Sep 400.00; 23 Sep 100.00; 24 Sep −200.00.
        assert.deepEqual(p.firstBelowZero, { date: "2026-09-24", balance: -20_000 });
        assert.equal(p.lowest.date, "2026-09-29");
        assert.equal(run({ startBalance: 100_000 }).firstBelowZero, null);
        // Already below zero today: today is the first day.
        assert.equal(run({ startBalance: -1 }).firstBelowZero?.date, "2026-09-20");
    });

    it("adds up to the end balance to the paisa, one-offs inside everyday", () => {
        const p = run({
            startBalance: 2_474_981,
            dailySpend: 249_142,
            oneOffPerDay: 160_365,
            bills: [bill({ dueDate: ist(2026, 10, 3), amount: 2_000_000 }), bill({ id: "s", name: "PPF", toInvestment: "inv", dueDate: ist(2026, 10, 5), amount: 1_000_000 })],
            expected: [expected()],
        });
        reconciles(p);
        const n = p.days.length - 1;
        assert.equal(p.totals.everyday, 249_142 * n);
        assert.equal(p.totals.oneOffs, 160_365 * n);
        assert.equal(p.totals.bills, 2_000_000);
        assert.equal(p.totals.sips, 1_000_000);
        assert.equal(p.totals.income, 2 * 19_531_650);
    });

    it("steps an expected income from its anchor day: the 31st is the last day of short months", () => {
        // 10 Jan 2028 (a leap year) to 29 Feb; 31 Dec is 10 days late, so not expected.
        const at = new Date("2028-01-10T06:30:00Z");
        const p = projectCashFlow({ now: at, zone: ZONE, startBalance: 0, dailySpend: 0, bills: [], income: [], expected: [expected({ anchorDay: 31 })] });
        assert.deepEqual(incomeDays(p as ReturnType<typeof run>), ["2028-01-31", "2028-02-29"]);
        const nov = projectCashFlow({ now: new Date("2026-11-21T06:30:00Z"), zone: ZONE, startBalance: 0, dailySpend: 0, bills: [], income: [], expected: [expected({ anchorDay: 31 })] });
        assert.deepEqual(incomeDays(nov as ReturnType<typeof run>), ["2026-11-30", "2026-12-31"]);
        assert.deepEqual(expectedDays(31, "2027-02-10", "2027-03-31"), ["2027-01-31", "2027-02-28", "2027-03-31"]);
        // Around a month end in Los Angeles: 30 Nov 23:44 there is still November.
        const la = projectCashFlow({ now: new Date("2026-12-01T07:44:00Z"), zone: "America/Los_Angeles", startBalance: 0, dailySpend: 0, bills: [], income: [], expected: [expected({ anchorDay: 30 })] });
        assert.equal(la.days[0].date, "2026-11-30");
        assert.deepEqual(incomeDays(la as ReturnType<typeof run>), ["2026-11-30", "2026-12-30"]);
    });

    it("doesn't expect a month's income again once it came in, early or late", () => {
        // Today 20 Sep, anchor the 28th. Came in on 19 Sep (early): only 28 Oct is left.
        const early = run({ expected: [expected()], arrived: [{ matchKey: "payday amazon", amount: 19_554_400, day: "2026-09-19" }] });
        assert.deepEqual(incomeDays(early), ["2026-10-28"]);
        // A different name, or an amount more than 20% off, isn't it.
        assert.deepEqual(incomeDays(run({ expected: [expected()], arrived: [{ matchKey: "bonus", amount: 19_554_400, day: "2026-09-19" }] })), ["2026-09-28", "2026-10-28"]);
        assert.deepEqual(incomeDays(run({ expected: [expected()], arrived: [{ matchKey: "payday amazon", amount: 10_000_000, day: "2026-09-19" }] })), ["2026-09-28", "2026-10-28"]);
        // More than 10 days early is last month's.
        assert.deepEqual(incomeDays(run({ expected: [expected()], arrived: [{ matchKey: "payday amazon", amount: 19_554_400, day: "2026-09-17" }] })), ["2026-09-28", "2026-10-28"]);
        // Anchor the 15th: due 5 days ago and not in yet, so it's on today; once in, it's gone.
        assert.deepEqual(incomeDays(run({ expected: [expected({ anchorDay: 15 })] })), ["2026-09-20", "2026-10-15"]);
        assert.deepEqual(incomeDays(run({ expected: [expected({ anchorDay: 15 })], arrived: [{ matchKey: "payday amazon", amount: 19_531_650, day: "2026-09-18" }] })), ["2026-10-15"]);
        // Anchor the 5th: 15 days late is skipped, as detected income is.
        assert.deepEqual(incomeDays(run({ expected: [expected({ anchorDay: 5 })] })), ["2026-10-05"]);
        // One arrival settles one month only.
        assert.deepEqual(incomeDays(run({ expected: [expected({ anchorDay: 15 }), expected({ id: "e2", anchorDay: 16 })], arrived: [{ matchKey: "payday amazon", amount: 19_531_650, day: "2026-09-18" }] })), ["2026-09-20", "2026-10-15", "2026-10-16"]);
    });

    it("shows a bill paid from an uncounted account on its day without moving the balance", () => {
        const p = run({ bills: [bill({ dueDate: ist(2026, 9, 25), counted: false, accountName: "ICICI Rupay Credit Card" }), bill({ id: "b2", dueDate: ist(2026, 9, 26) })] });
        const [item] = day(p, "2026-09-25").items;
        assert.equal(item.counted, false);
        assert.equal(item.accountName, "ICICI Rupay Credit Card");
        assert.equal(day(p, "2026-09-25").balance, 5_000_000);
        assert.equal(day(p, "2026-09-26").balance, 3_500_000);
        assert.equal(p.totals.bills, 2 * 1_500_000);
        reconciles(p);
        // Unset: counted, as before.
        assert.equal(run({ bills: [bill({ dueDate: ist(2026, 9, 25) })] }).days.find((d) => d.date === "2026-09-25")!.items[0].counted, true);
        // An expected income into an uncounted account is the same.
        const inv = run({ expected: [expected({ counted: false })] });
        assert.equal(inv.endBalance, 5_000_000);
        assert.equal(inv.totals.income, 0);
    });
});
