import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi, type TestUser } from "../harness";
import { failed, resetClock, setClock, txn, tripWithExpense } from "./readHelpers";

// GET /reviews (reviewService and its timeline) for March 2026 and two weeks around it, with
// the clock frozen at Wednesday 15 April 2026, noon in Kolkata. Each figure is worked out from
// the rows below. Trips are in the 2.8.1 totals (`expenses`, `saved`), with `tripExpenses` saying
// how much; the review's biggest expense and, from 2.8.4, the timeline's are everyday only (D21).
// Sentences use exact paise and one-decimal percentages (Q3).

const api = useTestApi();
afterEach(resetClock);
after(resetClock);

const NOW = "2026-04-15T06:30:00Z";
let me: TestUser;
const cat: Record<string, string> = {};

before(async () => {
    await api.ready();
    // Signed up on the real clock: its token outlives every frozen date below.
    me = await api.user("reviews");
    setClock("2026-02-01T06:30:00Z");
    for (const c of (await me.send("GET", "/categories")).json.data as { _id: string; name: string }[]) cat[c.name] = c._id;
    const bank = await me.account("Bank", { startingBalance: 3_000_000 });
    const fund = await me.account("Index fund", { type: "investment", startingBalance: 500_000 });
    const gold = await me.account("Gold", { type: "investment", startingBalance: 200_000 });
    const friend = await me.account("Ravi", { type: "person", startingBalance: 0 });
    const spend = (amount: number, category: string, at: string) => txn(me, "expense", amount, bank, at, { category: cat[category], title: category });
    const bill = async (name: string, amount: number, dueDate: string, recurring: boolean) => {
        const r = await me.send("POST", "/bills", { name, amount, dueDate, recurring, ...(recurring ? { frequency: "monthly" } : {}), account: bank });
        assert.equal(r.status, 201, r.text);
        return r.json.data._id as string;
    };
    const water = await bill("Water", 5_000, "2026-03-05T06:30:00Z", false);
    const gym = await bill("Gym", 20_000, "2026-03-10T06:30:00Z", true);
    const phone = await bill("Phone", 7_000, "2026-03-20T06:30:00Z", false);

    await txn(me, "income", 1_000_000, bank, "2026-02-01T06:30:00Z");
    await spend(400_000, "Groceries", "2026-02-10T06:30:00Z");

    await txn(me, "income", 1_200_000, bank, "2026-03-01T06:30:00Z");
    await spend(100_000, "Groceries", "2026-03-03T06:30:00Z");
    await spend(50_000, "Shopping", "2026-03-09T06:30:00Z");
    for (const d of ["13", "14", "15"]) await spend(500, "Cafes & Snacks", `2026-03-${d}T06:30:00Z`);
    await txn(me, "transfer", 100_000, bank, "2026-03-15T06:30:00Z", { toAccount: fund });
    await tripWithExpense(me, [friend], bank, 300_000, "2026-03-20T06:30:00Z");
    await txn(me, "positiveAdjustment", 30_000, fund, "2026-03-25T06:30:00Z");
    await txn(me, "negativeAdjustment", 5_000, gold, "2026-03-26T06:30:00Z");
    await spend(1_000, "Restaurants", "2026-03-31T18:29:59Z");
    await spend(2_000, "Restaurants", "2026-03-31T18:30:00Z");

    // The only highlight March logs: the warm-up streak, seen on the 16th.
    setClock("2026-03-16T06:30:00Z");
    assert.equal((await me.send("GET", "/highlights")).json.data.highlights[0]?.ruleId, "logging_streak");
    setClock("2026-03-08T06:30:00Z");
    assert.equal((await me.send("POST", `/bills/${water}/pay`, { account: bank })).status, 200);
    setClock("2026-03-10T06:30:00Z");
    assert.equal((await me.send("POST", `/bills/${gym}/pay`, { account: bank })).status, 200);
    setClock("2026-03-12T06:30:00Z");
    for (const [name, target, amount] of [["Holiday", 1_000_000, 50_000], ["Bike", 500_000, 20_000]] as const) {
        const g = await me.send("POST", "/goals", { name, target });
        assert.equal((await me.send("POST", `/goals/${g.json.data._id}/contribute`, { amount })).status, 200);
    }
    setClock("2026-03-18T06:30:00Z");
    assert.equal((await me.send("POST", `/bills/${phone}/pay`, { account: bank })).status, 200);
    resetClock();
});

test("month: March's figures, habits, net worth, goals, bills and investments", async () => {
    setClock(NOW);
    const r = await me.send("GET", "/reviews");
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.message, "Review fetched");
    const { timeline, ...d } = r.json.data;
    assert.deepEqual(d, {
        period: "month", offset: -1, periodLabel: "March 2026",
        periodStart: "2026-02-28T18:30:00.000Z", periodEnd: "2026-03-31T18:30:00.000Z",
        // 1,200,000 in; out: groceries, shopping, tea, the trip share, the 23:59:59 dinner and the three bills.
        // (865,500 − 600,000) / 600,000 = 44.25%.
        verdict: { headline: "₹8,655.00 saved this period", detail: "Up 44.3% from last time." },
        income: 1_200_000, expenses: 334_500, tripExpenses: 150_000, saved: 865_500,
        previousIncome: 1_000_000, previousExpenses: 400_000, previousTripExpenses: 0, previousSaved: 600_000,
        // The bills have no category, so they are in no slice. `pct` (2.8.1) divides by the slices'
        // sum, 302,500; `share` by everyday spending, 184,500, which counts the bills' 32,000.
        categories: [
            { categoryId: "trips", name: "Trips", total: 150_000, pct: 50 },
            { categoryId: cat["Food & Dining"], name: "Food & Dining", total: 102_500, pct: 34, share: 55.6 },
            { categoryId: cat.Shopping, name: "Shopping", total: 50_000, pct: 17, share: 27.1 },
        ],
        uncategorised: { total: 32_000, share: 17.3 },
        other: null,
        biggestExpense: { title: "Groceries", amount: 100_000, occurredAt: "2026-03-03T06:30:00.000Z" },
        // Days with a row: 1, 3, 8, 9, 10, 13, 14, 15, 18, 20, 31. The 25th and 26th are adjustments only.
        // 11 days logged anything; 10 had spending (1 Mar is the salary alone), so 21 no-spend
        // days, as the dashboard counts them (gaps row 111).
        habits: { streakAtEnd: 1, activeDays: 11, totalDays: 31, noSpendDays: 21 },
        // 4,300,000 on 1 March; +890,500 over March (adjustments included).
        netWorth: { total: 5_190_500, previousTotal: 4_300_000 },
        goals: [{ goalId: d.goals[0].goalId, name: "Holiday", contributed: 50_000 }, { goalId: d.goals[1].goalId, name: "Bike", contributed: 20_000 }],
        // Water, Phone and Gym's 10 March occurrence, which its payment names (gaps row 44).
        bills: { paidCount: 3, dueCount: 3, late: [{ name: "Water", daysLate: 3 }] },
        investments: { contributed: 100_000, portfolioChange: 25_000, biggestGainer: { name: "Index fund", amount: 30_000 } },
    });
});

test("a review is built from a user id and a zone, with no request, the same as GET /reviews (gaps row 115)", async () => {
    setClock(NOW);
    const { buildReview } = await import("../../src/services/reviewService");
    const { tripRule } = await import("../../src/services/tripEntries");
    const viaHttp = (await me.send("GET", "/reviews?period=month&offset=-1&trips=entries")).json.data;
    const direct = JSON.parse(JSON.stringify(await buildReview(me.id, "Asia/Kolkata", "month", -1, tripRule("entries", "Asia/Kolkata"))));
    assert.deepEqual(direct, viaHttp);
});

test("month: the timeline is dated and sorted; its biggest expense is the everyday one", async () => {
    setClock(NOW);
    const { timeline } = (await me.send("GET", "/reviews?period=month&offset=-1")).json.data;
    assert.deepEqual(timeline, [
        // Everyday weeks from the 1st: 100,000, 76,000, 7,500 (the trip's 150,000 left out), then
        // nothing: the first is heaviest at 100,000 against a 45,875 average. With the trip, as
        // up to 2.8.3, the standout was the empty fourth week ("lightest … ₹0 spent").
        // Dated at midnight on 1 March in India, and the close on 31 March (gaps row 235).
        { date: "2026-02-28T18:30:00.000Z", kind: "warn", text: "Your heaviest week this period — ₹1,000.00 spent" },
        // The groceries, as `biggestExpense` says; 2.8.1 named the bigger trip share (1,500) here.
        { date: "2026-03-03T06:30:00.000Z", kind: "neutral", text: "Biggest expense of the period: Groceries, ₹1,000.00" },
        { date: "2026-03-08T06:30:00.000Z", kind: "warn", text: "Water was paid 3 days late" },
        { date: "2026-03-12T06:30:00.000Z", kind: "win", text: "₹500.00 added to Holiday" },
        { date: "2026-03-16T06:30:00.000Z", kind: "win", text: "3 days in a row logging transactions" },
        { date: "2026-03-31T18:29:59.999Z", kind: "win", text: "Period closes: ₹8,655.00 saved" },
    ]);
});

test("week: last week and the week across the month end; no net worth for a week", async () => {
    setClock(NOW);
    const last = (await me.send("GET", "/reviews?period=week")).json.data;
    // en-IN puts the day first (docs/api-reference.md shows "Aug 18 – 24").
    assert.deepEqual([last.periodLabel, last.periodStart, last.periodEnd], ["6 Apr – 12", "2026-04-05T18:30:00.000Z", "2026-04-12T18:30:00.000Z"]);
    assert.deepEqual([last.income, last.expenses, last.saved, last.previousExpenses, last.previousSaved], [0, 0, 0, 3_000, -3_000]);
    assert.deepEqual(last.verdict, { headline: "₹0.00 saved this period", detail: "Up 100.0% from last time." });
    assert.deepEqual([last.netWorth, last.biggestExpense, last.categories, last.goals], [null, null, [], []]);
    assert.deepEqual(last.habits, { streakAtEnd: 0, activeDays: 0, totalDays: 7, noSpendDays: 7 });
    assert.deepEqual(last.investments, { contributed: 0, portfolioChange: 0, biggestGainer: null });
    assert.deepEqual(last.timeline, [{ date: "2026-04-12T18:29:59.999Z", kind: "win", text: "Period closes: ₹0.00 saved" }]);
    assert.deepEqual([last.tripExpenses, last.uncategorised], [0, { total: 0, share: 0 }]);

    const across = (await me.send("GET", "/reviews?period=week&offset=-2")).json.data;
    assert.deepEqual([across.periodLabel, across.expenses, across.biggestExpense.amount], ["30 Mar – 5 Apr", 3_000, 2_000]);
    assert.deepEqual(across.habits, { streakAtEnd: 0, activeDays: 2, totalDays: 7, noSpendDays: 5 });
    // A week has no standout-week line, and nothing in it is bigger than the restaurant bill.
    assert.deepEqual(across.timeline.map((m: { text: string }) => m.text), [
        "Biggest expense of the period: Restaurants, ₹20.00",
        // The true minus, as the app prints it.
        "Period closes: −₹30.00 saved",
    ]);
    assert.equal(across.timeline[1].kind, "neutral");
});

test("month: a new user's review has nothing to compare and no history", async () => {
    setClock(NOW);
    const u = await api.user("reviews-new");
    const empty = (await u.send("GET", "/reviews")).json.data;
    assert.deepEqual(empty.verdict, { headline: "₹0.00 saved this period", detail: "No prior period with any saving to compare against yet." });
    assert.deepEqual([empty.netWorth, empty.investments, empty.biggestExpense, empty.goals], [null, null, null, []]);
    assert.deepEqual(empty.bills, { paidCount: 0, dueCount: 0, late: [] });
    assert.deepEqual(empty.timeline, [{ date: "2026-03-31T18:29:59.999Z", kind: "win", text: "Period closes: ₹0.00 saved" }]);
    // An account that starts after the month it is asked about: no net worth for it.
    const b = await u.account("Bank", { startingBalance: 100_000 });
    await txn(u, "expense", 1_000, b, "2026-04-02T06:30:00Z");
    assert.equal((await u.send("GET", "/reviews")).json.data.netWorth, null);
});

test("reviews: the running period, other periods and bad offsets are 400; signed out 401", async () => {
    setClock(NOW);
    failed(await me.send("GET", "/reviews?offset=0"), 400, "invalid_input", "That period hasn't finished yet");
    failed(await me.send("GET", "/reviews?period=week&offset=1"), 400, "invalid_input", "That period hasn't finished yet");
    failed(await me.send("GET", "/reviews?period=day"), 400, "invalid_input");
    failed(await me.send("GET", "/reviews?period=year"), 400, "invalid_input");
    failed(await me.send("GET", "/reviews?offset=last"), 400, "invalid_input");
    assert.equal((await me.send("GET", "/reviews?utm=x")).status, 200, "unknown parameters are dropped");
    failed(await api.send("GET", "/reviews"), 401, "unauthenticated");
    // Another user's review of the same month is their own: nothing.
    const other = await api.user("reviews-other");
    const theirs = (await other.send("GET", "/reviews")).json.data;
    assert.deepEqual([theirs.income, theirs.expenses, theirs.categories, theirs.goals, theirs.bills.paidCount], [0, 0, [], [], 0]);
});

test("past five categories the rest is one Other row, and the shares add up to 100.0 (gaps row 209)", async () => {
    const u = await api.user("reviews-other");
    const c: Record<string, string> = {};
    for (const x of (await u.send("GET", "/categories")).json.data as { _id: string; name: string; parent: string | null }[]) if (!x.parent) c[x.name] = x._id;
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    const spend: [string, number][] = [["Bills & Utilities", 40_000], ["Food & Dining", 25_000], ["Shopping", 12_000], ["Transportation", 9_000], ["Entertainment", 6_000], ["Healthcare", 5_000], ["Others", 3_000]];
    for (const [name, amount] of spend) await txn(u, "expense", amount, bank, "2026-03-10T06:30:00Z", { category: c[name], title: name });
    await txn(u, "expense", 1_000, bank, "2026-03-11T06:30:00Z", { title: "No category" });
    setClock(NOW);
    const d = (await u.send("GET", "/reviews?period=month&offset=-1&trips=entries")).json.data;
    assert.equal(d.categories.length, 5);
    assert.deepEqual(d.other, { total: 8_000, share: 8, count: 2 });
    const sum = d.categories.reduce((s: number, x: { share: number }) => s + x.share, 0) + d.uncategorised.share + d.other.share;
    assert.equal(Math.round(sum * 10) / 10, 100);
});

test("one-off bills are due in the month of the day they name, through a zone change across the month edge", async () => {
    const u = await api.user("reviews-due-zone");
    const bank = await u.account("Bank", { startingBalance: 1_000_000 });
    setClock("2026-04-10T06:30:00Z");
    for (const [name, dueDate] of [["Insurance", "2026-05-01"], ["Fee", "2026-04-30"]]) {
        assert.equal((await u.send("POST", "/bills", { name, amount: 1_000, dueDate, recurring: false, account: bank })).status, 201);
    }
    setClock("2026-06-15T06:30:00Z");
    const due = async () => {
        const [may, april] = await Promise.all([-1, -2].map((offset) => u.send("GET", `/reviews?period=month&offset=${offset}`)));
        return [april.json.data.bills.dueCount, may.json.data.bills.dueCount];
    };
    assert.deepEqual(await due(), [1, 1], "in Kolkata");
    // West across the edge through the app: the bills are re-anchored and keep their days.
    assert.equal((await u.send("PATCH", "/users/me", { prefs: { timeZone: "Europe/London" } })).status, 200);
    assert.deepEqual(await due(), [1, 1], "in London");
    // The zone moved with the instants left where London wrote them (as a restore or an older
    // API can leave them): 1 May's midnight in London is 30 April in Los Angeles.
    await api.db().collection("users").updateOne({ email: u.email }, { $set: { "prefs.timeZone": "America/Los_Angeles" } });
    assert.deepEqual(await due(), [1, 1], "in Los Angeles, read by the stored day");
});

test("a bill paid in July and again in August stays paid in July's review (gaps row 44)", async () => {
    const u = await api.user("reviews-bill-periods");
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    setClock("2026-06-20T06:30:00Z");
    const bill = async (body: Record<string, unknown>) => {
        const r = await u.send("POST", "/bills", { account: bank, ...body });
        assert.equal(r.status, 201, r.text);
        return r.json.data._id as string;
    };
    const rent = await bill({ name: "Rent", amount: 2_500_000, dueDate: "2026-07-05", recurring: true, frequency: "monthly" });
    const fee = await bill({ name: "Fee", amount: 10_000, dueDate: "2026-07-10", recurring: false });
    const pay = async (id: string, at: string) => {
        setClock(at);
        const r = await u.send("POST", `/bills/${id}/pay`, { account: bank });
        assert.equal(r.status, 200, r.text);
    };
    await pay(rent, "2026-07-05T06:30:00Z");
    await pay(fee, "2026-07-12T06:30:00Z");
    await pay(rent, "2026-08-08T06:30:00Z");

    const payments = await api.ro.col("transactions").find<{ billId: unknown; billDueDay: string }>({ userId: new ObjectId(u.id) });
    assert.deepEqual(payments.map((t) => [String(t.billId), t.billDueDay]).sort(),
        [[rent, "2026-07-05"], [rent, "2026-08-05"], [fee, "2026-07-10"]].sort());

    setClock("2026-10-15T06:30:00Z");
    const month = async (offset: number) => {
        const r = await u.send("GET", `/reviews?period=month&offset=${offset}`);
        assert.equal(r.status, 200, r.text);
        return r.json.data.bills;
    };
    assert.deepEqual(await month(-3), { paidCount: 2, dueCount: 2, late: [{ name: "Fee", daysLate: 2 }] }, "July");
    assert.deepEqual(await month(-2), { paidCount: 1, dueCount: 1, late: [{ name: "Rent", daysLate: 3 }] }, "August");
    assert.deepEqual(await month(-1), { paidCount: 0, dueCount: 1, late: [] }, "September: Rent due on the 5th, unpaid");

    // Payments made before Pay tagged them read as they always did: by `lastPaidAt`, with
    // recurring bills in neither due nor late.
    await api.db().collection("transactions").updateMany({ userId: new ObjectId(u.id) }, { $unset: { billId: 1, billDueDay: 1 } });
    assert.deepEqual(await month(-3), { paidCount: 1, dueCount: 1, late: [{ name: "Fee", daysLate: 2 }] }, "July, untagged");
    assert.deepEqual(await month(-2), { paidCount: 1, dueCount: 0, late: [] }, "August, untagged");
});

test("a recurring bill paid late is due, late and on the timeline in its closed week and month (gaps row 44)", async () => {
    const u = await api.user("reviews-bill-week");
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    setClock("2026-07-20T06:30:00Z");
    const created = await u.send("POST", "/bills", { name: "Gym", amount: 1_50_000, dueDate: "2026-08-05", recurring: true, frequency: "monthly", account: bank });
    assert.equal(created.status, 201, created.text);
    // Due Wednesday 5 August, paid Saturday 8 August: 3 days late, inside the week of 3-9 August.
    setClock("2026-08-08T06:30:00Z");
    assert.equal((await u.send("POST", `/bills/${created.json.data._id}/pay`, { account: bank })).status, 200);

    const read = async (now: string, query: string) => {
        setClock(now);
        const r = await u.send("GET", `/reviews?${query}`);
        assert.equal(r.status, 200, r.text);
        const { periodLabel, bills, timeline } = r.json.data as { periodLabel: string; bills: unknown; timeline: { kind: string; text: string; date: string }[] };
        return { periodLabel, bills, late: timeline.filter((m) => m.text.includes("paid")).map((m) => [m.kind, m.text, m.date]) };
    };
    const lateMoment = [["warn", "Gym was paid 3 days late", "2026-08-08T06:30:00.000Z"]];
    assert.deepEqual(await read("2026-08-12T06:30:00Z", "period=week&offset=-1"),
        { periodLabel: "3 Aug – 9", bills: { paidCount: 1, dueCount: 1, late: [{ name: "Gym", daysLate: 3 }] }, late: lateMoment }, "the week");
    assert.deepEqual(await read("2026-08-12T06:30:00Z", "period=week&offset=-2"),
        { periodLabel: "27 Jul – 2 Aug", bills: { paidCount: 0, dueCount: 0, late: [] }, late: [] }, "the week before");
    assert.deepEqual(await read("2026-09-12T06:30:00Z", "period=month&offset=-1"),
        { periodLabel: "August 2026", bills: { paidCount: 1, dueCount: 1, late: [{ name: "Gym", daysLate: 3 }] }, late: lateMoment }, "the month");
    // September's occurrence (the 5th) was never paid: due, not paid, nothing late.
    assert.deepEqual(await read("2026-10-12T06:30:00Z", "period=month&offset=-1"),
        { periodLabel: "September 2026", bills: { paidCount: 0, dueCount: 1, late: [] }, late: [] }, "the month after");
});

test("a bill paid ahead, inside its reminder lead, reads paid in the period it's due too; one paid after its period doesn't (gaps row 330)", async () => {
    const u = await api.user("reviews-bill-early");
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    // Dates in the past: the harness's token lives a week from the real clock.
    setClock("2025-12-20T06:30:00Z");
    const bill = async (body: Record<string, unknown>) => {
        const r = await u.send("POST", "/bills", { account: bank, reminderDays: 3, ...body });
        assert.equal(r.status, 201, r.text);
        return r.json.data._id as string;
    };
    const rent = await bill({ name: "Rent", amount: 2_500_000, dueDate: "2026-01-02", recurring: true, frequency: "monthly" });
    const fee = await bill({ name: "Fee", amount: 10_000, dueDate: "2026-01-01", recurring: false });
    const pay = async (id: string, at: string) => {
        setClock(at);
        const r = await u.send("POST", `/bills/${id}/pay`, { account: bank });
        assert.equal(r.status, 200, r.text);
    };
    // Both paid on 30 December, for days in January.
    await pay(rent, "2025-12-30T06:30:00Z");
    await pay(fee, "2025-12-30T07:30:00Z");
    // Rent's 2 February occurrence paid on 5 March, after February closed.
    await pay(rent, "2026-03-05T06:30:00Z");

    setClock("2026-04-15T06:30:00Z");
    const month = async (offset: number) => {
        const r = await u.send("GET", `/reviews?period=month&offset=${offset}`);
        assert.equal(r.status, 200, r.text);
        return r.json.data.bills;
    };
    assert.deepEqual(await month(-4), { paidCount: 2, dueCount: 0, late: [] }, "December: paid then, as before");
    assert.deepEqual(await month(-3), { paidCount: 2, dueCount: 2, late: [] }, "January: what was due was paid, not 0 of 2");
    assert.deepEqual(await month(-2), { paidCount: 0, dueCount: 1, late: [] }, "February: closed with Rent unpaid");
    assert.deepEqual(await month(-1), { paidCount: 1, dueCount: 1, late: [{ name: "Rent", daysLate: 31 }] }, "March: paid late");
});

test("a bill payment moved out of its month by an edit takes the bill's paid out of that month (gaps row 334)", async () => {
    const u = await api.user("reviews-bill-moved");
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    // Dates in the past: the harness's token lives a week from the real clock.
    setClock("2026-02-10T06:30:00Z");
    const created = await u.send("POST", "/bills", { name: "Club", amount: 80_000, dueDate: "2026-02-15", recurring: true, frequency: "monthly", account: bank });
    assert.equal(created.status, 201, created.text);
    setClock("2026-02-15T06:30:00Z");
    assert.equal((await u.send("POST", `/bills/${created.json.data._id}/pay`, { account: bank })).status, 200);
    const [payment] = await api.ro.col("transactions").find<{ _id: unknown }>({ userId: new ObjectId(u.id), billId: { $exists: true } });
    // Paid on the 15th, then corrected to the day it really went: 3 March. lastPaidAt stays 15 Feb.
    const moved = await u.send("PATCH", `/transactions/${String(payment._id)}`, { occurredAt: "2026-03-03T06:30:00.000Z" });
    assert.equal(moved.status, 200, moved.text);

    setClock("2026-04-15T06:30:00Z");
    const month = async (offset: number) => {
        const r = await u.send("GET", `/reviews?period=month&offset=${offset}`);
        assert.equal(r.status, 200, r.text);
        return r.json.data.bills;
    };
    assert.deepEqual(await month(-2), { paidCount: 0, dueCount: 1, late: [] }, "February: due on the 15th, not paid in February");
    assert.deepEqual(await month(-1), { paidCount: 1, dueCount: 1, late: [{ name: "Club", daysLate: 16 }] }, "March: paid on the 3rd, 16 days late");

    // Moved a second time, to 10 April: March loses it too, April has it.
    const again = await u.send("PATCH", `/transactions/${String(payment._id)}`, { occurredAt: "2026-04-10T06:30:00.000Z" });
    assert.equal(again.status, 200, again.text);
    setClock("2026-05-15T06:30:00Z");
    assert.deepEqual(await month(-3), { paidCount: 0, dueCount: 1, late: [] }, "February, after two moves");
    assert.deepEqual(await month(-2), { paidCount: 0, dueCount: 1, late: [] }, "March: due on the 15th, unpaid");
    assert.deepEqual(await month(-1), { paidCount: 1, dueCount: 1, late: [{ name: "Club", daysLate: 54 }] }, "April: paid on the 10th for 15 February");
});

test("a one-off bill's payment moved out of its month takes its paid and its lateness with it (gaps row 334)", async () => {
    const u = await api.user("reviews-oneoff-moved");
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    // Dates in the past: the harness's token lives a week from the real clock.
    setClock("2026-03-01T06:30:00Z");
    const created = await u.send("POST", "/bills", { name: "Fee", amount: 10_000, dueDate: "2026-03-10", recurring: false, account: bank });
    assert.equal(created.status, 201, created.text);
    setClock("2026-03-12T06:30:00Z");
    assert.equal((await u.send("POST", `/bills/${created.json.data._id}/pay`, { account: bank })).status, 200);
    const [payment] = await api.ro.col("transactions").find<{ _id: unknown }>({ userId: new ObjectId(u.id), billId: { $exists: true } });
    const moved = await u.send("PATCH", `/transactions/${String(payment._id)}`, { occurredAt: "2026-04-02T06:30:00.000Z" });
    assert.equal(moved.status, 200, moved.text);

    setClock("2026-05-15T06:30:00Z");
    const month = async (offset: number) => {
        const r = await u.send("GET", `/reviews?period=month&offset=${offset}`);
        assert.equal(r.status, 200, r.text);
        return r.json.data.bills;
    };
    // lastPaidAt stays 12 March: before row 334 March read paid, 2 days late.
    assert.deepEqual(await month(-2), { paidCount: 0, dueCount: 1, late: [] }, "March: due on the 10th, not paid in March");
    assert.deepEqual(await month(-1), { paidCount: 1, dueCount: 0, late: [{ name: "Fee", daysLate: 23 }] }, "April: paid on the 2nd, 23 days late");
});
