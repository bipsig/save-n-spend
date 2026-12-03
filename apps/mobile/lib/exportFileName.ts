// One name for every file the app exports: the report and the period it covers (gaps row 71),
// so "Last month" exported on 14 Nov is `save-n-spend-transactions-2026-10`, and two exports of
// different periods on one day never overwrite each other. Pure (lib/exportFileName.test.ts).

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

/** The period between two `YYYY-MM-DD` or two `YYYY-MM` keys, as short as names it. A month
 *  or year that is still running ("this month", to today) is named as that month or year. */
export const periodSlug = (start: string, end: string): string => {
  if (start === end) return start;
  if (DAY.test(start) && DAY.test(end)) {
    if (start.endsWith("-01") && start.slice(0, 7) === end.slice(0, 7)) return start.slice(0, 7);
    if (start.endsWith("-01-01") && start.slice(0, 4) === end.slice(0, 4)) return start.slice(0, 4);
  }
  if (MONTH.test(start) && MONTH.test(end) && start.endsWith("-01") && end.endsWith("-12") && start.slice(0, 4) === end.slice(0, 4)) {
    return start.slice(0, 4);
  }
  return `${start}_to_${end}`;
};

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * `save-n-spend-<report>-<period>`, without the extension. `report` is a few words ("Investments
 * PPF" → `investments-ppf`). With no start, the file holds everything up to `end` (or `today`).
 */
export const exportFileName = (report: string, start: string | null | undefined, end: string | null | undefined, today: string): string => {
  const period = start ? periodSlug(start, end ?? today) : `all-to-${end ?? today}`;
  return `save-n-spend-${slug(report)}-${period}`;
};
