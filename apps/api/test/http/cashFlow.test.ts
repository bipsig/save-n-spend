import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi, type TestUser } from "../harness";
import { failed, resetClock, setClock } from "./readHelpers";
import type { CashFlowPayload } from "@save-n-spend/types";

// Cash flow 2.9.0 (design 1.8, 6): first day below zero, totals, the everyday split and the
// one-off switch, expected income and its routes, the month-word detector with dismissals on
// both keys, card-paid bills, backup, and what the 2.8.8/2.8.9 apps' plain GET still gets.

const api = useTestApi();
afterEach(() => resetClock());

// Sat, 21 Nov 2026 12:00 IST, as in design 1.2.
const NOV21 = "2026-11-21T06:30:00.000Z";
const at = (day: string) => new Date(`${day}T06:30:00.000Z`).toISOString();

const flow = async (u: TestUser, query = ""): Promise<Required<CashFlowPayload>> => {
    const r = await u.send("GET", `/cash-flow${query}`);
    assert.equal(r.status, 200, r.text);
    return r.json.data;
};
const incomeDays = (p: CashFlowPayload) => p.days.filter((d) => d.items.some((i) => i.kind === "income")).map((d) => d.date);
const reconciles = (p: Required<CashFlowPayload>) =>
    assert.equal(p.startBalance + p.totals.income - p.totals.bills - p.totals.sips - p.totals.everyday, p.endBalance);

type Setup = { u: TestUser; bank: string; card: string; fund: string; foodCat: string; payCat: string };
const tx = async (s: Setup, body: Record<string, unknown>) => {
    const r = await s.u.send("POST", "/transactions", { account: s.bank, category: body.type === "income" ? s.payCat : s.foodCat, ...body });
    assert.equal(r.status, 201, r.text);
    return r.json.data._id as string;
};

/** Sagnik's shape on 21 Nov: two paydays titled by month, regular spending and one big one-off. */
const sagnik = async (tag: string): Promise<Setup> => {
    const u = await api.user(tag);
    const s: Setup = {
        u,
        bank: await u.account("UCO Savings", { startingBalance: 2_474_981 }),
        card: await u.account("ICICI Rupay", { type: "credit_card", startingBalance: -1_523_700 }),
        fund: await u.account("Franklin", { type: "investment", startingBalance: 28_085_033 }),
        foodCat: await u.category("expense"),
        payCat: await u.category("income"),
    };
    await u.account("Mayank", { type: "person", startingBalance: 1_454_394 });
    await tx(s, { type: "income", amount: 19_554_400, title: "Payday Amazon - Sept 26", occurredAt: at("2026-09-29") });
    await tx(s, { type: "income", amount: 19_508_900, title: "Payday Amazon - Oct 26", occurredAt: at("2026-10-28") });
    for (const d of ["2026-10-05", "2026-10-20", "2026-11-02", "2026-11-15"]) await tx(s, { type: "expense", amount: 150_000, title: "Groceries", occurredAt: at(d) });
    await tx(s, { type: "expense", amount: 1_415_757, title: "Samsung Odyssey Monitor", occurredAt: at("2026-10-10") });
    assert.equal((await u.send("POST", "/bills", { name: "Flat Rent", amount: 2_000_000, dueDate: "2026-12-03", recurring: true, frequency: "monthly" })).status, 201);
    // The transactions moved the bank; start it again from the dev figure.
    assert.equal((await u.send("PATCH", `/accounts/${s.bank}/balance`, { balance: 2_474_981 })).status, 200);
    return s;
};

let s: Setup;
before(async () => {
    await api.ready();
    setClock(NOV21);
    s = await sagnik("cashflow");
    resetClock();
});

test("no income expected: first day below zero, totals that add up, the last income offered", async () => {
    setClock(NOV21);
    const p = await flow(s.u);
    assert.equal(p.days[0].date, "2026-11-21");
    assert.equal(p.days.at(-1)!.date, "2026-12-31");
    assert.deepEqual(incomeDays(p), [], "two paydays aren't a pattern yet");
    assert.ok(p.firstBelowZero, "goes below zero");
    assert.equal(p.firstBelowZero!.date, p.days.find((d) => d.balance < 0)!.date);
    assert.notEqual(p.firstBelowZero!.date, p.lowest.date, "the warning no longer names the horizon end");
    reconciles(p);
    assert.equal(p.totals.income, 0);
    assert.equal(p.totals.everyday, p.dailySpend * (p.days.length - 1));

    assert.deepEqual(p.income.expected, []);
    const last = p.income.lastSeen!;
    assert.equal(last.title, "Payday Amazon - Oct 26");
    assert.equal(last.amount, 19_508_900);
    assert.equal(last.date, "2026-10-28");
    assert.equal(last.latest, true);
    assert.equal(last.key, "income:payday amazon");
    assert.deepEqual(last.suggestion, { name: "Payday Amazon", amount: 19_531_650, anchorDay: 28, account: s.bank, basedOn: ["2026-09-29", "2026-10-28"] });

    // Accounts: what counts and what's left out, with amounts.
    assert.deepEqual(p.accounts.counted.map((a) => [a.name, a.balance]), [["UCO Savings", 2_474_981], ["Cash", 0]], "the signup Cash account counts too");
    assert.deepEqual(p.accounts.left.cards, { count: 1, balance: -1_523_700 });
    assert.deepEqual(p.accounts.left.investments, { count: 1, balance: 28_085_033 });
    assert.deepEqual(p.accounts.left.people, { count: 1, balance: 1_454_394 });
});

test("everyday spending in two parts; ?oneOffs=0 leaves the big purchase out", async () => {
    setClock(NOV21);
    const p = await flow(s.u);
    const e = p.everyday;
    assert.equal(e.threshold, 300_000);
    assert.equal(e.regularCount, 4);
    assert.equal(e.oneOffCount, 1);
    assert.deepEqual(e.biggest, [{ title: "Samsung Odyssey Monitor", amount: 1_415_757 }]);
    assert.equal(e.from, "2026-10-05");
    assert.equal(e.regularPerDay + e.oneOffPerDay, p.dailySpend);
    assert.equal(e.oneOffsCounted, true);
    assert.equal(p.totals.oneOffs, e.oneOffPerDay * (p.days.length - 1));
    // 47 days (5 Oct 12:00 to 21 Nov 12:00): 6,000.00 regular, 14,157.57 one-off.
    assert.equal(e.days, 47);
    assert.equal(e.regularPerDay, Math.round(600_000 / 47));
    assert.equal(p.dailySpend, Math.round(2_015_757 / 47));

    const off = await flow(s.u, "?oneOffs=0");
    assert.equal(off.dailySpend, e.regularPerDay);
    assert.equal(off.everyday.oneOffsCounted, false);
    assert.equal(off.totals.oneOffs, 0);
    reconciles(off);
    assert.ok(off.endBalance > p.endBalance);
    failed(await s.u.send("GET", "/cash-flow?oneOffs=2"), 400, "invalid_input");
});

test("Expect it monthly: on the 28th each month, above zero; the 31st steps to month ends", async () => {
    setClock(NOV21);
    const u = (await sagnik("cashflow-expect")).u;
    const before = await flow(u);
    const sug = before.income.lastSeen!.suggestion;
    const created = await u.send("POST", "/cash-flow/income", { name: sug.name, amount: sug.amount, anchorDay: sug.anchorDay, account: sug.account, patternKey: before.income.lastSeen!.key });
    assert.equal(created.status, 201, created.text);
    const id = created.json.data._id as string;
    assert.equal(created.json.data.userId, undefined);

    const p = await flow(u);
    assert.deepEqual(incomeDays(p), ["2026-11-28", "2026-12-28"]);
    const item = p.days.find((d) => d.date === "2026-11-28")!.items[0];
    assert.equal(item.expectedIncomeId, id);
    assert.equal(item.patternKey, undefined, "the 2.8.9 app's 'Not a regular income?' needs a pattern key, so it does nothing");
    assert.equal(item.counted, true);
    assert.equal(p.totals.income, 2 * 19_531_650);
    reconciles(p);
    assert.equal(p.income.lastSeen, null, "nothing to offer once it's expected");
    assert.equal(p.income.expected.length, 1);
    assert.equal(p.income.expected[0].counted, true);
    // A second one from the same suggestion is refused.
    failed(await u.send("POST", "/cash-flow/income", { name: "Again", amount: 1, anchorDay: 1, patternKey: "income:payday amazon" }), 409, "duplicate");

    const r = await u.send("PATCH", `/cash-flow/income/${id}`, { anchorDay: 31 });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(incomeDays(await flow(u)), ["2026-11-30", "2026-12-31"]);
    // Into an investment: refused from verify-2.9.0 X3. One saved before that (set here in the
    // database) shows on its day, not in the balance.
    const fund = await u.account("Fund", { type: "investment", startingBalance: 0 });
    failed(await u.send("PATCH", `/cash-flow/income/${id}`, { account: fund }), 400, "invalid_input");
    await api.db().collection("expectedincomes").updateOne({ _id: new ObjectId(id) }, { $set: { account: new ObjectId(fund) } });
    const inv = await flow(u);
    assert.equal(inv.totals.income, 0);
    assert.equal(inv.days.find((d) => d.date === "2026-11-30")!.items[0].counted, false);
    assert.equal(inv.days.find((d) => d.date === "2026-11-30")!.items[0].accountName, "Fund");
    reconciles(inv);

    assert.equal((await u.send("GET", "/cash-flow/income")).json.data.length, 1);
    assert.equal((await u.send("DELETE", `/cash-flow/income/${id}`)).status, 200);
    assert.deepEqual(incomeDays(await flow(u)), []);
    failed(await u.send("DELETE", `/cash-flow/income/${id}`), 404, "not_found");
});

test("a salary already in for the month isn't expected again", async () => {
    setClock("2026-11-24T06:30:00.000Z");
    const t = await sagnik("cashflow-arrived");
    const r = await t.u.send("POST", "/cash-flow/income", { name: "Payday Amazon", amount: 19_531_650, anchorDay: 28, account: t.bank });
    assert.equal(r.status, 201, r.text);
    // Came in 8 days early.
    await tx(t, { type: "income", amount: 19_600_000, title: "Payday Amazon - Nov 26", occurredAt: at("2026-11-20") });
    assert.deepEqual(incomeDays(await flow(t.u)), ["2026-12-28"]);
    // On 1 Dec IST (30 Nov 18:44 UTC), with November's already in, only 28 Dec is left.
    setClock("2026-11-30T18:44:00.000Z");
    assert.deepEqual(incomeDays(await flow(t.u)), ["2026-12-28", "2027-01-28"]);
});

test("a late expected income stays expected on today for a week", async () => {
    setClock("2026-12-02T06:30:00.000Z");
    const u = await api.user("cashflow-late");
    const bank = await u.account("Bank", { startingBalance: 100_000 });
    assert.equal((await u.send("POST", "/cash-flow/income", { name: "Salary", amount: 5_000_000, anchorDay: 30, account: bank })).status, 201);
    assert.deepEqual(incomeDays(await flow(u)), ["2026-12-02", "2026-12-30", "2027-01-30"]);
    setClock("2026-12-08T06:30:00.000Z");
    assert.deepEqual(incomeDays(await flow(u)), ["2026-12-30", "2027-01-30"]);
});

test("Los Angeles at 30 Nov 23:44 there: today is 30 Nov and the horizon ends 31 Dec", async () => {
    setClock("2026-12-01T07:44:00.000Z");
    const u = await api.user("cashflow-la");
    assert.equal((await u.send("PATCH", "/users/me", { prefs: { timeZone: "America/Los_Angeles" } })).status, 200);
    const bank = await u.account("Bank", { startingBalance: 100_000 });
    assert.equal((await u.send("POST", "/cash-flow/income", { name: "Salary", amount: 5_000_000, anchorDay: 31, account: bank })).status, 201);
    const p = await flow(u);
    assert.equal(p.days[0].date, "2026-11-30");
    assert.equal(p.days.at(-1)!.date, "2026-12-31");
    assert.deepEqual(incomeDays(p), ["2026-11-30", "2026-12-31"]);
});

test("a bill paid from a card shows on its day without moving the bank; unset is as before", async () => {
    setClock(NOV21);
    const u = await api.user("cashflow-card");
    const bank = await u.account("Bank", { startingBalance: 10_000_000 });
    const card = await u.account("Card", { type: "credit_card", startingBalance: 0 });
    const fund = await u.account("Fund", { type: "investment", startingBalance: 0 });
    const bill = async (body: Record<string, unknown>) => assert.equal((await u.send("POST", "/bills", { amount: 1_000_000, recurring: true, frequency: "monthly", ...body })).status, 201);
    await bill({ name: "Franklin SIP", dueDate: "2026-12-17", toInvestment: fund, account: card });
    await bill({ name: "Flat Rent", dueDate: "2026-12-03", account: bank });
    await bill({ name: "Wifi", dueDate: "2026-12-05" });
    const p = await flow(u);
    const on = (d: string) => p.days.find((x) => x.date === d)!;
    assert.deepEqual(on("2026-12-17").items.map((i) => [i.kind, i.counted, i.accountName]), [["sip", false, "Card"]]);
    assert.equal(on("2026-12-17").balance, on("2026-12-16").balance);
    assert.deepEqual(on("2026-12-03").items.map((i) => [i.counted, i.accountName]), [[true, "Bank"]]);
    assert.deepEqual(on("2026-12-05").items.map((i) => [i.counted, i.accountName ?? null]), [[true, null]]);
    assert.equal(p.totals.sips, 0);
    assert.equal(p.totals.bills, 2_000_000);
    reconciles(p);
});

test("month words: one group, and a dismissal under the old or the new key still holds", async () => {
    setClock(NOV21);
    const u = await api.user("cashflow-words");
    const t: Setup = { u, bank: await u.account("Bank", { startingBalance: 10_000_000 }), card: "", fund: "", foodCat: await u.category("expense"), payCat: await u.category("income") };
    for (const [d, m] of [["2026-08-10", "August"], ["2026-09-10", "September"], ["2026-10-10", "October"], ["2026-11-10", "November"]]) {
        await tx(t, { type: "expense", amount: 99_900, title: `Wifi bill ${m}`, occurredAt: at(d) });
    }
    const keys = async () => (await u.send("GET", "/recurring")).json.data.expenses.map((x: { key: string }) => x.key);
    assert.deepEqual(await keys(), ["expense:wifi bill"]);
    // A 2.8.9 dismissal, saved under the key a month's title had then.
    await api.db().collection("recurringdismissals").insertOne({ userId: new ObjectId(u.id), key: "expense:wifi bill october" });
    assert.deepEqual(await keys(), []);
    await api.db().collection("recurringdismissals").deleteMany({ userId: new ObjectId(u.id) });
    assert.deepEqual(await keys(), ["expense:wifi bill"]);
    assert.equal((await u.send("POST", "/recurring/dismiss", { key: "expense:wifi bill" })).status, 200);
    assert.deepEqual(await keys(), []);

    // "It's not regular" on the last income uses the same dismissal.
    const v = await sagnik("cashflow-notregular");
    assert.equal((await v.u.send("POST", "/recurring/dismiss", { key: "income:payday amazon" })).status, 200);
    assert.equal((await flow(v.u)).income.lastSeen, null);
});

test("expected income: inputs are checked, accounts must be yours and live, ids yours", async () => {
    setClock(NOV21);
    const u = await api.user("cashflow-checks");
    const other = await api.user("cashflow-other");
    const theirs = await other.account("Theirs", { startingBalance: 0 });
    const old = await u.account("Old", { startingBalance: 0 });
    assert.equal((await u.send("DELETE", `/accounts/${old}`)).status, 200);
    const ok = { name: "Salary", amount: 100, anchorDay: 1 };
    for (const bad of [{ anchorDay: 0 }, { anchorDay: 32 }, { anchorDay: 1.5 }, { amount: 0 }, { amount: 1.5 }, { name: "" }, { name: "x".repeat(61) }, { unexpected: 1 }]) {
        failed(await u.send("POST", "/cash-flow/income", { ...ok, ...bad }), 400, "invalid_input");
    }
    failed(await u.send("POST", "/cash-flow/income", { ...ok, account: theirs }), 400, "invalid_reference");
    failed(await u.send("POST", "/cash-flow/income", { ...ok, account: old }), 400, "invalid_reference");
    // Only the kinds cash flow counts (verify-2.9.0 X3).
    const NOT_COUNTED = "Expected income can only go into a bank, cash or wallet account";
    const kinds: Record<string, string> = {};
    for (const type of ["bank", "cash", "wallet", "credit_card", "person", "investment"]) kinds[type] = await u.account(`A ${type}`, { type, startingBalance: 0 });
    for (const type of ["credit_card", "person", "investment"]) {
        const r = await u.send("POST", "/cash-flow/income", { ...ok, account: kinds[type] });
        failed(r, 400, "invalid_input", NOT_COUNTED);
        assert.equal(r.json.issues[0].path, "account");
    }
    for (const type of ["bank", "cash", "wallet"]) {
        const r = await u.send("POST", "/cash-flow/income", { ...ok, account: kinds[type] });
        assert.equal(r.status, 201, r.text);
        assert.equal((await u.send("DELETE", `/cash-flow/income/${r.json.data._id}`)).status, 200);
    }
    const id = (await u.send("POST", "/cash-flow/income", ok)).json.data._id as string;
    failed(await u.send("PATCH", `/cash-flow/income/${id}`, { account: kinds.person }), 400, "invalid_input", NOT_COUNTED);
    failed(await u.send("PATCH", `/cash-flow/income/${id}`, {}), 400, "invalid_input");
    failed(await u.send("PATCH", `/cash-flow/income/${id}`, { account: theirs }), 400, "invalid_reference");
    failed(await other.send("PATCH", `/cash-flow/income/${id}`, { amount: 5 }), 404, "not_found");
    failed(await other.send("DELETE", `/cash-flow/income/${id}`), 404, "not_found");
    assert.equal((await other.send("GET", "/cash-flow/income")).json.data.length, 0);
    assert.equal((await u.send("PATCH", `/cash-flow/income/${id}`, { account: null })).status, 200);
    // Archiving the account it goes into leaves it with none (counted, as an unset bill account).
    const bank = await u.account("Bank", { startingBalance: 0 });
    assert.equal((await u.send("PATCH", `/cash-flow/income/${id}`, { account: bank })).status, 200);
    assert.equal((await u.send("DELETE", `/accounts/${bank}`)).status, 200);
    assert.equal((await u.send("GET", "/cash-flow/income")).json.data[0].account, null);
});

test("Expect it monthly three times at once, each with its own key: one 201, two 409 (verify-2.9.0 X1)", async () => {
    const u = await api.user("cashflow-race");
    const body = { name: "Salary", amount: 100, anchorDay: 1, patternKey: "income:salary" };
    const replies = await Promise.all([1, 2, 3].map((n) => u.send("POST", "/cash-flow/income", body, { headers: { "Idempotency-Key": `race-${n}-${Date.now()}` } })));
    assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409, 409], replies.map((r) => r.text).join("\n"));
    for (const r of replies.filter((x) => x.status === 409)) failed(r, 409, "duplicate", "You already have an expected income for this suggestion");
    assert.equal(await api.ro.col("expectedincomes").count({ userId: new ObjectId(u.id) }), 1);
    // Hand-added ones have no pattern and may repeat; the index leaves them out.
    for (const name of ["Rent in", "Rent in"]) assert.equal((await u.send("POST", "/cash-flow/income", { name, amount: 50, anchorDay: 5 })).status, 201);
    const ix = (await api.db().collection("expectedincomes").indexes()).find((i) => i.name === "userId_1_patternKey_1_unique");
    assert.deepEqual([ix?.unique, ix?.partialFilterExpression], [true, { patternKey: { $type: "string" } }]);
});

test("backup carries expected income; a backup without it leaves the user's as they are", async () => {
    setClock(NOV21);
    const u = await api.user("cashflow-backup");
    const bank = await u.account("Bank", { startingBalance: 0 });
    assert.equal((await u.send("POST", "/cash-flow/income", { name: "Salary", amount: 100, anchorDay: 28, account: bank })).status, 201);
    const backup = (await u.send("GET", "/backup")).json.data;
    assert.equal(backup.expectedIncomes.length, 1);
    assert.equal((await u.send("DELETE", `/cash-flow/income/${backup.expectedIncomes[0]._id}`)).status, 200);
    assert.equal((await u.send("POST", "/backup/restore", { ...backup, confirm: true })).status, 200);
    const back = (await u.send("GET", "/cash-flow/income")).json.data;
    assert.deepEqual(back.map((e: { _id: string; account: string; anchorDay: number }) => [e._id, e.account, e.anchorDay]), [[backup.expectedIncomes[0]._id, bank, 28]]);
    const { expectedIncomes: _gone, ...older } = backup;
    assert.equal((await u.send("POST", "/backup/restore", { ...older, confirm: true })).status, 200);
    assert.equal((await u.send("GET", "/cash-flow/income")).json.data.length, 1);
    // Another user's account in it is refused.
    const other = await api.user("cashflow-backup-other");
    const theirs = await other.account("Theirs", { startingBalance: 0 });
    const foreign = { ...backup, expectedIncomes: [{ ...backup.expectedIncomes[0], account: theirs }], confirm: true };
    failed(await u.send("POST", "/backup/restore", foreign), 400, "invalid_reference");
});

test("the 2.8.8/2.8.9 request: a plain GET keeps every field it reads", async () => {
    setClock(NOV21);
    const p = await flow(s.u);
    for (const k of ["startBalance", "dailySpend", "days", "lowest", "endBalance"]) assert.ok(k in p, k);
    assert.equal(p.dailySpend, p.everyday.regularPerDay + p.everyday.oneOffPerDay);
    assert.equal(p.endBalance, p.days.at(-1)!.balance);
    assert.ok(p.days.every((d) => d.items.every((i) => ["bill", "sip", "income"].includes(i.kind) && i.amount > 0)));
});

test("the No income expected prefill names the account only when it can take an expected income", async () => {
    setClock(NOV21);
    const u = await api.user("prefill");
    const pay = await u.category("income");
    let amount = 500_000;
    // Each income is bigger than the last, so it is the one offered; saving it covers it.
    const lastInto = async (type: string, archive = false) => {
        const into = await u.account(`Into ${type}${archive ? " archived" : ""}`, { type, startingBalance: 0 });
        amount += 100_000;
        const r = await u.send("POST", "/transactions", { type: "income", amount, title: `Cashback ${type}${archive ? " archived" : ""}`, account: into, category: pay, occurredAt: at("2026-11-10") });
        assert.equal(r.status, 201, r.text);
        if (archive) assert.equal((await u.send("DELETE", `/accounts/${into}`)).status, 200);
        const last = (await flow(u)).income.lastSeen!;
        assert.equal(last.amount, amount);
        const saved = await u.send("POST", "/cash-flow/income", { ...last.suggestion, basedOn: undefined, patternKey: last.key });
        return { into, account: last.suggestion.account, status: saved.status, text: saved.text };
    };
    for (const type of ["bank", "cash", "wallet"]) {
        const r = await lastInto(type);
        assert.equal(r.account, r.into, type);
        assert.equal(r.status, 201, r.text);
    }
    for (const [type, archive] of [["credit_card", false], ["person", false], ["bank", true]] as const) {
        const r = await lastInto(type, archive);
        assert.equal(r.account, null, `${type}${archive ? " archived" : ""}`);
        assert.equal(r.status, 201, `saving the prefill as it is: ${r.text}`);
    }
});
