// Repeating budgets (2.9.0, decision 4 a): what a row says about where its limit comes from,
// which "Use … for" choice the limit sheet offers, and the request each choice sends. Pure, so
// node:test runs it; the API's services/budgetMath.ts holds the resolution rule itself.
import { MONTHS, MONTHS_LONG } from "./format/months";

export type BudgetKind = "month" | "repeating" | "override";
export type Scope = "month" | "onward";

type Row = { budget: { _id: string; month: string; limit: number; repeat?: boolean; endMonth?: string | null }; kind?: BudgetKind; usualLimit?: number };

/** An older API sends no `kind`: every row is a one-month budget there. */
export const kindOf = (row: Row): BudgetKind => row.kind ?? (row.budget.repeat ? "repeating" : "month");

const parts = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { year: y, index: m - 1 };
};
export const longMonth = (month: string): string => MONTHS_LONG[parts(month).index] ?? month;
const shortMonth = (month: string, viewing: string): string => {
  const { year, index } = parts(month);
  return parts(viewing).year === year ? MONTHS[index] : `${MONTHS[index]} ${year}`;
};

/** The row's second line: "Every month since Nov", "December only · usually ₹10,000.00",
 *  "September only". `money` formats the usual limit (privacy-masked by the caller). */
export const sourceLine = (row: Row, viewing: string, money: (paise: number) => string): string => {
  const kind = kindOf(row);
  if (kind === "repeating") {
    if (row.budget.endMonth === row.budget.month) return `${longMonth(row.budget.month)} only`;
    const until = row.budget.endMonth ? `, until ${shortMonth(row.budget.endMonth, viewing)}` : "";
    return `Every month since ${shortMonth(row.budget.month, viewing)}${until}`;
  }
  const only = `${longMonth(viewing)} only`;
  return kind === "override" && row.usualLimit !== undefined ? `${only} · usually ${money(row.usualLimit)}` : only;
};

/** Whether the sheet asks "Use … for": only in the current month (a past month is edited for
 *  that month alone), and on an edit only once the limit changed. */
export const asksScope = (o: { closed: boolean; isEdit: boolean; changed: boolean }): boolean =>
  !o.closed && (!o.isEdit || o.changed);

/** The choice the sheet starts on: a new budget and a repeating one go on (4.1); a one-month
 *  budget or an override stays a one-month change. */
export const defaultScope = (row: Row | null): Scope => (!row || kindOf(row) === "repeating" ? "onward" : "month");

export const scopeLabels = (month: string): Record<Scope, string> => ({
  month: `${longMonth(month)} only`,
  onward: `${longMonth(month)} on`,
});

/** The line under the choice: what happens to the other months. `usual` is the limit the
 *  following month goes back to, when there is one. */
export const scopeNote = (scope: Scope, month: string, o: { isEdit: boolean; usual: string | null }): string => {
  const prev = longMonth(shiftMonth(month, -1));
  const next = longMonth(shiftMonth(month, 1));
  if (!o.isEdit) return scope === "onward" ? `Repeats every month until you stop it.` : `Just for ${longMonth(month)}. ${next} starts with no budget.`;
  if (scope === "onward") return `${prev} and earlier keep what they had.`;
  return o.usual ? `${next} goes back to ${o.usual}. ${prev} and earlier keep what they had.` : `Only ${longMonth(month)} changes.`;
};

export const shiftMonth = (month: string, by: number): string => {
  const { year, index } = parts(month);
  const d = new Date(Date.UTC(year, index + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** The body a save sends. A past month is always that month alone. */
export const createBody = (category: string, month: string, limit: number, scope: Scope, closed: boolean) =>
  ({ category, month, limit, ...(!closed && scope === "onward" ? { repeat: true } : {}) });

export const editBody = (row: Row, month: string, limit: number, scope: Scope, closed: boolean) => {
  const s: Scope = closed ? "month" : scope;
  // A one-month budget kept as one, in its own month: the plain PATCH every API answers.
  if (s === "month" && kindOf(row) === "month") return { limit };
  return { limit, scope: s, month };
};

/** How "Undo" reverses an edit: send the old limit with the same scope, or, where the edit
 *  made a new override, remove it. Null where no request restores it (a one-month budget made
 *  to repeat). */
export const undoFor = (row: Row, sent: { scope?: Scope; month?: string }, savedId: string):
  | { kind: "patch"; path: string; previous: Record<string, unknown> }
  | { kind: "delete"; path: string }
  | null => {
  const kind = kindOf(row);
  if (sent.scope === "month" && kind === "repeating") return { kind: "delete", path: `/budgets/${savedId}` };
  if (sent.scope === "onward" && kind !== "repeating") return null;
  return { kind: "patch", path: `/budgets/${savedId}`, previous: { limit: row.budget.limit, ...(sent.scope ? { scope: sent.scope, month: sent.month } : {}) } };
};

