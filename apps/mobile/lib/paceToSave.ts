/**
 * What the month is on pace to save: income so far, less spending so far and the same daily
 * rate across the days left. The rate is all of this month's spending, the figure it is taken
 * from, never Safe to spend's budgeted burn rate (lib/forecast, gaps row 112). Income is not
 * projected: it is lumpy, and income to date only understates savings, the safer way to be wrong.
 */
export const paceToSave = (income: number, expense: number, daysElapsed: number, daysLeft: number): number =>
  income - (expense + Math.round(expense / Math.max(1, daysElapsed)) * daysLeft);
