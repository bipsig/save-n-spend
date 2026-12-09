import { test } from "node:test";
import assert from "node:assert/strict";
import type { CashFlowDay, CashFlowItem, CashFlowPayload } from "@save-n-spend/types";
import { belowZeroReason, emptyMonth, firstGuessDays, hero, incomeCard, itemMeta, legendFor, occurrences, ordinalDay, pageState, waterfall, type Fmt } from "./cashFlowView";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt: Fmt = {
  day: (k) => { const d = new Date(`${k}T00:00:00Z`); return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; },
  money: (p) => `${p < 0 ? "−" : ""}₹${(Math.abs(p) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
};
const masked: Fmt = { ...fmt, money: () => "₹ ••••" };

// 21 Nov to 31 Dec, the dev copy's shape (design 1.3), built day by day.
const build = (over: { start?: number; daily?: number; items?: Record<string, CashFlowItem[]> } = {}): CashFlowPayload => {
  const start = over.start ?? 2_474_981;
  const daily = over.daily ?? 249_142;
  const days: CashFlowDay[] = [];
  let bal = start;
  const totals = { income: 0, bills: 0, sips: 0, everyday: 0, oneOffs: 0 };
  for (let t = Date.UTC(2026, 10, 21), i = 0; t <= Date.UTC(2026, 11, 31); t += 86_400_000, i++) {
    const date = new Date(t).toISOString().slice(0, 10);
    if (i > 0) { bal -= daily; totals.everyday += daily; }
    const items = over.items?.[date] ?? [];
    for (const it of items) {
      if (it.counted === false) continue;
      bal += it.kind === "income" ? it.amount : -it.amount;
      totals[it.kind === "income" ? "income" : it.kind === "sip" ? "sips" : "bills"] += it.amount;
    }
    days.push({ date, items, balance: bal });
  }
  const lowest = days.reduce((l, d) => (d.balance < l.balance ? d : l), days[0]);
  const below = days.find((d) => d.balance < 0) ?? null;
  return {
    startBalance: start, dailySpend: daily, days, lowest: { date: lowest.date, balance: lowest.balance }, endBalance: bal,
    firstBelowZero: below && { date: below.date, balance: below.balance }, totals,
    income: { expected: [], lastSeen: { title: "Payday Amazon - Oct 26", amount: 19_508_900, date: "2026-10-28", latest: true, key: "income:payday amazon", suggestion: { name: "Payday Amazon", amount: 19_531_650, anchorDay: 28, account: "a1", basedOn: ["2026-09-29", "2026-10-28"] } } },
  };
};
const bills = {
  "2026-12-03": [{ kind: "bill", name: "Flat Rent", amount: 2_000_000, counted: true }],
  "2026-12-05": [{ kind: "sip", name: "PPF Account", amount: 1_000_000, counted: true }],
  "2026-12-10": [{ kind: "sip", name: "ICICI Mutual Fund", amount: 500_000, counted: true }],
  "2026-12-17": [{ kind: "sip", name: "Franklin Templeton SIP", amount: 1_000_000, counted: true }],
} as Record<string, CashFlowItem[]>;
const pay = (date: string): Record<string, CashFlowItem[]> => ({ [date]: [{ kind: "income", name: "Payday Amazon", amount: 19_531_650, expectedIncomeId: "e1", counted: true }] });

test("hero: the first day below zero on 21 Nov, as in the mockup", () => {
  const p = build({ items: bills });
  assert.equal(p.endBalance, -11_990_699, "the dev copy's 31 Dec");
  assert.deepEqual(p.firstBelowZero, { date: "2026-12-01", balance: -16_439 });
  assert.deepEqual(hero(p, fmt), { tone: "danger", title: "Below zero from Tue, 1 Dec", detail: "In 10 days, at this pace. No income is expected before then." });
  // A projection saved by 2.8.9 has no firstBelowZero: worked out from the days.
  const { firstBelowZero: _f, ...older } = p;
  assert.equal(hero(older as CashFlowPayload, fmt).title, "Below zero from Tue, 1 Dec");
  assert.deepEqual(hero(build({ start: -1 }), fmt), { tone: "danger", title: "Below zero today", detail: "Today, at this pace. No income is expected today." });
});

test("hero: above zero with the salary expected, and why the low point is where it is", () => {
  const p = build({ items: { ...bills, ...pay("2026-11-28"), ...pay("2026-12-28") } });
  assert.equal(p.firstBelowZero, null);
  assert.deepEqual(p.lowest, { date: "2026-11-27", balance: 980_129 });
  assert.equal(p.endBalance, 27_072_601);
  assert.deepEqual(hero(p, fmt), { tone: "success", title: "Above zero through Thu, 31 Dec", detail: "Lowest on Fri, 27 Nov, the day before Payday Amazon." });
  assert.equal(hero(build({ daily: 0 }), fmt).detail, "Lowest today.");
});

test("income card: only with nothing expected, and the amount goes through the mask", () => {
  const p = build({ items: bills });
  assert.deepEqual(incomeCard(p, fmt), { name: "Payday Amazon", until: "before Thu, 31 Dec", body: "Your last income was Payday Amazon, ₹1,95,089.00 on Wed, 28 Oct. If it comes every month, expect it here." });
  assert.equal(incomeCard(p, masked)!.body, "Your last income was Payday Amazon, ₹ •••• on Wed, 28 Oct. If it comes every month, expect it here.");
  assert.equal(incomeCard(build({ items: pay("2026-11-28") }), fmt), null);
  // An income into an uncounted account is still expected: no card.
  assert.equal(incomeCard(build({ items: { "2026-11-28": [{ kind: "income", name: "x", amount: 1, counted: false }] } }), fmt), null);
  const notLatest = build();
  notLatest.income!.lastSeen!.latest = false;
  assert.match(incomeCard(notLatest, fmt)!.body, /^Your biggest recent income was/);
  assert.equal(incomeCard({ ...build(), income: { expected: [], lastSeen: null } }, fmt), null);
  assert.equal(incomeCard({ ...build(), income: undefined }, fmt), null);
});

test("What changes adds up to 31 Dec, rows named as in the mockup", () => {
  const w = waterfall(build({ items: bills }), fmt)!;
  assert.equal(w.title, "What changes by Thu, 31 Dec");
  assert.deepEqual(w.rows.map((r) => [r.label, r.note ?? null, r.amount]), [
    ["Today", null, 2_474_981], ["Income", "none expected", 0], ["Bills", "Flat Rent", -2_000_000],
    ["SIPs", "3 SIPs", -2_500_000], ["Everyday", "₹2,491.42 a day", -9_965_680], ["Thu, 31 Dec", null, -11_990_699],
  ]);
  assert.equal(w.rows.slice(0, 5).reduce((s, r) => s + r.amount, 0), w.rows[5].amount);
  assert.equal(w.rows[5].width, 1);
  assert.ok(Math.abs(w.rows[0].width - 0.206) < 0.001);
  const paid = waterfall(build({ items: { ...bills, ...pay("2026-11-28"), ...pay("2026-12-28") } }), fmt)!;
  assert.deepEqual(paid.rows[1].note, "Payday Amazon × 2");
  assert.equal(paid.rows[1].amount, 39_063_300);
  assert.equal(paid.rows[1].width, 1);
  // A card-paid SIP is on its day but not in the sum.
  const card = waterfall(build({ items: { "2026-12-17": [{ kind: "sip", name: "Franklin", amount: 1_000_000, counted: false }] } }), fmt)!;
  assert.deepEqual([card.rows[3].note, card.rows[3].amount], ["none", -0]);
  assert.equal(waterfall({ ...build(), totals: undefined }, fmt), null);
});

test("calendar: the key lists what the month has; an empty month names the next item", () => {
  const p = build({ items: bills });
  assert.deepEqual(legendFor(p.days, "2026-11"), { kinds: [], belowZero: false });
  assert.deepEqual(legendFor(p.days, "2026-12"), { kinds: ["bill", "sip"], belowZero: true });
  assert.deepEqual(emptyMonth(p.days, "2026-11", "2026-11-21", fmt), { line: "Nothing else scheduled in November.", next: { date: "2026-12-03", label: "Next: Flat Rent on Thu, 3 Dec" } });
  assert.equal(emptyMonth(p.days, "2026-12", "2026-11-21", fmt), null);
  assert.deepEqual(emptyMonth(build().days, "2026-12", "2026-11-21", fmt), { line: "Nothing scheduled in December.", next: null });
});

test("item lines: expected or detected income, card-paid bills, overdue", () => {
  assert.equal(itemMeta({ kind: "income", name: "P", amount: 1, expectedIncomeId: "e" }), "Expected monthly · you set this");
  assert.equal(itemMeta({ kind: "income", name: "P", amount: 1, patternKey: "k", basedOnMonths: 4 }), "Expected · based on the last 4 months");
  assert.equal(itemMeta({ kind: "income", name: "P", amount: 1, expectedIncomeId: "e", counted: false, accountName: "Franklin" }), "Expected monthly · you set this · into Franklin, not counted");
  assert.equal(itemMeta({ kind: "sip", name: "F", amount: 1, counted: false, accountName: "ICICI Rupay" }), "SIP · from ICICI Rupay, not taken off");
  assert.equal(itemMeta({ kind: "bill", name: "R", amount: 1, counted: true, accountName: "UCO Savings" }), "Bill · from UCO Savings");
  assert.equal(itemMeta({ kind: "bill", name: "R", amount: 1 }), "Bill");
  assert.equal(itemMeta({ kind: "bill", name: "R", amount: 1, overdue: true }), "Overdue — still to pay");
  assert.equal(belowZeroReason({ date: "2026-12-01", items: [], balance: -1 }), "Everyday spending takes the balance under zero.");
  assert.equal(belowZeroReason({ date: "2026-12-03", items: bills["2026-12-03"], balance: -1 }), "Flat Rent takes the balance under zero.");
});

test("expect-income sheet: the day of the month and where it shows, the 31st in short months", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28, 31].map(ordinalDay), ["The 1st", "The 2nd", "The 3rd", "The 4th", "The 11th", "The 12th", "The 13th", "The 21st", "The 22nd", "The 23rd", "The 28th", "The 31st"]);
  assert.deepEqual(occurrences(28, "2026-11-21", "2026-12-31"), ["2026-11-28", "2026-12-28"]);
  assert.deepEqual(occurrences(31, "2026-11-21", "2026-12-31"), ["2026-11-30", "2026-12-31"]);
  assert.deepEqual(occurrences(31, "2028-01-10", "2028-02-29"), ["2028-01-31", "2028-02-29"]);
  assert.deepEqual(occurrences(5, "2026-11-21", "2026-12-31"), ["2026-12-05"]);
  assert.deepEqual(occurrences(30, "2026-12-15", "2027-01-31"), ["2026-12-30", "2027-01-30"]);
});

test("page states: no counted account, nothing to project, a first guess", () => {
  const p = build({ items: bills });
  assert.equal(pageState(p), "projection");
  assert.equal(pageState({ ...p, accounts: { counted: [], left: { cards: { count: 0, balance: 0 }, investments: { count: 0, balance: 0 }, people: { count: 0, balance: 0 } } } }), "noAccounts");
  assert.equal(pageState(build({ daily: 0 })), "nothing");
  assert.equal(firstGuessDays({ ...p, everyday: { regularPerDay: 1, oneOffPerDay: 0, days: 6, from: null, regularCount: 1, oneOffCount: 0, threshold: 300_000, biggest: [], oneOffsCounted: true } }), 6);
  assert.equal(firstGuessDays({ ...p, everyday: { regularPerDay: 1, oneOffPerDay: 0, days: 81, from: null, regularCount: 1, oneOffCount: 0, threshold: 300_000, biggest: [], oneOffsCounted: true } }), null);
  assert.equal(firstGuessDays(p), null);
});
