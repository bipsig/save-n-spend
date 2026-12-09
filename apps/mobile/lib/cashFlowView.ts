// What the 2.9.0 Cash flow page says (design 1.8 and 2, Layout A): the hero, the "No income
// expected" card, "What changes by …", the calendar's legend and "nothing scheduled" line, and
// each item's second line. Pure, so node:test runs it; the screen passes in how to print a day
// and an amount (formatCalendar, formatMoney), so the privacy mask applies.
import type { CashFlowDay, CashFlowItem, CashFlowItemKind, CashFlowPayload } from "@save-n-spend/types";
import { MONTHS_LONG } from "./format/months";

export type Fmt = { day: (key: string) => string; money: (paise: number) => string };

const DAY_MS = 86_400_000;
const index = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / DAY_MS;
export const daysBetween = (from: string, to: string): number => Math.round(index(to) - index(from));
const monthName = (month: string) => MONTHS_LONG[Number(month.slice(5, 7)) - 1] ?? month;

/** Counted items only move the balance (an older API sends no `counted`). */
export const counts = (item: CashFlowItem): boolean => item.counted !== false;

const incomeBy = (days: CashFlowDay[], last: string) =>
  days.some((d) => d.date <= last && d.items.some((i) => i.kind === "income" && counts(i)));

export type Hero = { tone: "danger" | "success"; title: string; detail: string };

/** The note under "In your accounts today": the first day below zero, or how long it stays above. */
export const hero = (data: CashFlowPayload, fmt: Fmt): Hero => {
  const today = data.days[0]?.date ?? "";
  const end = data.days[data.days.length - 1]?.date ?? today;
  // A projection saved by an older version has no firstBelowZero: work it out.
  const below = data.firstBelowZero !== undefined ? data.firstBelowZero : (data.days.find((d) => d.balance < 0) ?? null);
  if (below) {
    const n = daysBetween(today, below.date);
    // The title already says today, so the note doesn't again.
    const when = n === 0 ? "At this pace" : `${n === 1 ? "Tomorrow" : `In ${n} days`}, at this pace`;
    const why = incomeBy(data.days, below.date) ? "" : n === 0 ? " No income is expected today." : " No income is expected before then.";
    return { tone: "danger", title: n === 0 ? "Below zero today" : `Below zero from ${fmt.day(below.date)}`, detail: `${when}.${why}` };
  }
  const low = data.lowest;
  const after = data.days.find((d) => daysBetween(low.date, d.date) === 1);
  const income = after?.items.find((i) => i.kind === "income" && counts(i));
  const detail = low.date === today
    ? "Lowest today."
    : income ? `Lowest on ${fmt.day(low.date)}, the day before ${income.name}.` : `Lowest on ${fmt.day(low.date)}.`;
  return { tone: "success", title: `Above zero through ${fmt.day(end)}`, detail };
};

/** The "No income expected" card: nothing coming in over the whole projection, and an income
 *  the server saw recently. Null when it doesn't show. */
export const incomeCard = (data: CashFlowPayload, fmt: Fmt): { name: string; body: string; until: string } | null => {
  const last = data.income?.lastSeen;
  if (!last) return null;
  if (data.days.some((d) => d.items.some((i) => i.kind === "income"))) return null;
  const end = data.days[data.days.length - 1]?.date ?? "";
  const name = last.suggestion.name;
  const lead = last.latest ? "Your last income was" : "Your biggest recent income was";
  return { name, until: `before ${fmt.day(end)}`, body: `${lead} ${name}, ${fmt.money(last.amount)} on ${fmt.day(last.date)}. If it comes every month, expect it here.` };
};

export type WaterfallRow = { key: string; label: string; note?: string; amount: number; tone: "start" | "income" | "bill" | "sip" | "everyday" | "end"; width: number };

const names = (items: CashFlowItem[], one: string, many: string): string => {
  if (items.length === 0) return "none";
  const unique = [...new Set(items.map((i) => i.name))];
  if (unique.length === 1) return items.length === 1 ? unique[0] : `${unique[0]} × ${items.length}`;
  return `${items.length} ${items.length === 1 ? one : many}`;
};

/** "What changes by …": today, what comes in and goes out, and where it ends. The rows add up
 *  to the end balance (the server's `totals`); widths are shares of the biggest row. */
export const waterfall = (data: CashFlowPayload, fmt: Fmt): { title: string; rows: WaterfallRow[] } | null => {
  const t = data.totals;
  if (!t) return null;
  const items = data.days.flatMap((d) => d.items.filter(counts));
  const of = (kind: CashFlowItemKind) => items.filter((i) => i.kind === kind);
  const end = data.days[data.days.length - 1]?.date ?? "";
  const raw: Omit<WaterfallRow, "width">[] = [
    { key: "today", label: "Today", amount: data.startBalance, tone: "start" },
    { key: "income", label: "Income", note: of("income").length ? names(of("income"), "income", "incomes") : "none expected", amount: t.income, tone: "income" },
    { key: "bills", label: "Bills", note: names(of("bill"), "bill", "bills"), amount: -t.bills, tone: "bill" },
    { key: "sips", label: "SIPs", note: names(of("sip"), "SIP", "SIPs"), amount: -t.sips, tone: "sip" },
    { key: "everyday", label: "Everyday", note: `${fmt.money(data.dailySpend)} a day`, amount: -t.everyday, tone: "everyday" },
    { key: "end", label: fmt.day(end), amount: data.endBalance, tone: "end" },
  ];
  const biggest = Math.max(1, ...raw.map((r) => Math.abs(r.amount)));
  return { title: `What changes by ${fmt.day(end)}`, rows: raw.map((r) => ({ ...r, width: Math.abs(r.amount) / biggest })) };
};

/** The kinds the calendar's key lists for a month: only those that occur, plus "below zero". */
export const legendFor = (days: CashFlowDay[], month: string): { kinds: CashFlowItemKind[]; belowZero: boolean } => {
  const inMonth = days.filter((d) => d.date.startsWith(month));
  const present = new Set(inMonth.flatMap((d) => d.items.map((i) => i.kind)));
  return { kinds: (["bill", "sip", "income"] as const).filter((k) => present.has(k)), belowZero: inMonth.some((d) => d.balance < 0) };
};

/** Under a month with nothing scheduled: what it says, and the next item it pages to. */
export const emptyMonth = (days: CashFlowDay[], month: string, todayKey: string, fmt: Fmt): { line: string; next: { date: string; label: string } | null } | null => {
  if (days.some((d) => d.date.startsWith(month) && d.items.length > 0)) return null;
  const line = month === todayKey.slice(0, 7) ? `Nothing else scheduled in ${monthName(month)}.` : `Nothing scheduled in ${monthName(month)}.`;
  const next = days.find((d) => d.date > `${month}-31` && d.items.length > 0);
  return { line, next: next ? { date: next.date, label: `Next: ${next.items[0].name} on ${fmt.day(next.date)}` } : null };
};

/** The line under an item's name. */
export const itemMeta = (item: CashFlowItem): string => {
  if (item.kind === "income") {
    const base = item.expectedIncomeId ? "Expected monthly · you set this" : `Expected · based on the last ${item.basedOnMonths} months`;
    if (counts(item)) return base;
    return `${base} · into ${item.accountName ?? "an account that isn't counted"}, not counted`;
  }
  const base = item.overdue ? "Overdue — still to pay" : item.kind === "sip" ? "SIP" : "Bill";
  if (!counts(item)) return `${base} · from ${item.accountName ?? "an account that isn't counted"}, not taken off`;
  return item.accountName ? `${base} · from ${item.accountName}` : base;
};

/** Why the first day below zero gets there, for its row in "Coming up". */
export const belowZeroReason = (day: CashFlowDay): string => {
  const out = day.items.find((i) => i.kind !== "income" && counts(i));
  return out ? `${out.name} takes the balance under zero.` : "Everyday spending takes the balance under zero.";
};

/** "The 28th". */
export const ordinalDay = (n: number): string => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `The ${n}${tail}`;
};

/** An expected income's next days in the projection, for the sheet's "Shows on …" line. */
export const occurrences = (anchorDay: number, todayKey: string, endKey: string): string[] => {
  const out: string[] = [];
  const [y, m] = todayKey.split("-").map(Number);
  for (let n = 0; n < 3; n++) {
    const year = y + Math.floor((m - 1 + n) / 12);
    const month = ((m - 1 + n) % 12) + 1;
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const key = `${year}-${String(month).padStart(2, "0")}-${String(Math.min(anchorDay, last)).padStart(2, "0")}`;
    if (key > endKey) break;
    if (key >= todayKey) out.push(key);
  }
  return out;
};

/** Which state the page is in before the projection is drawn. */
export const pageState = (data: CashFlowPayload): "noAccounts" | "nothing" | "projection" => {
  if (data.accounts && data.accounts.counted.length === 0) return "noAccounts";
  if (data.dailySpend === 0 && data.days.every((d) => d.items.length === 0)) return "nothing";
  return "projection";
};

/** Under two weeks of spending, the daily figure is a first guess. */
export const firstGuessDays = (data: CashFlowPayload): number | null => {
  const days = data.everyday?.days ?? 0;
  return days > 0 && days < 14 ? days : null;
};
