import type { ITransaction, Paginated, ReviewPayload, ReviewPeriod } from "@save-n-spend/types";
import { rangeBounds, rangeNavLabel } from "@/lib/dateRange";
import { count } from "@/lib/format/count";
import { useApiQuery } from "@/lib/query/useApiQuery";
import { dayKey, useAppZone } from "@/lib/zone";
import { useSession } from "@/store/session";

// GET /reviews?period=&offset= — computed on demand, same shape as useHealthScore/
// useDashboardSummary. `offset` must be -1 or older (a review is a CLOSED period; the
// server rejects 0).
export const useReview = (period: ReviewPeriod, offset: number, enabled = true) =>
  useApiQuery<ReviewPayload>(enabled ? `/reviews?period=${period}&offset=${offset}&trips=entries` : null);

/** The "YYYY-MM-DD" a period's own start falls on — reused as a stable key: two calls
 *  with the same period/offset always agree, and it doubles as something a human could
 *  read if it ever showed up in a log. Built on `rangeBounds`, the exact same calendar
 *  math the Activity screen's own period filter already uses. */
export const periodKey = (period: ReviewPeriod, offset: number): string | undefined =>
  rangeBounds(period, offset).startDate;

/** The period that just closed — offset -1, relative to today. What the auto-surface
 *  banner compares against `useSeen`'s `lastReviewedPeriod`. */
export const currentPeriodKey = (period: ReviewPeriod): string | undefined =>
  periodKey(period, -1);

/**
 * The bills card's line (gaps row 331). Due leads: "1 due" after "1 paid" read as still owed.
 * Paid is not "paid this period" once anything is due, since a bill paid ahead counts in the
 * period it is due as well (gaps row 330). Nor "1 of 1 due paid": paid also holds bills paid
 * in the period for an occurrence due later, so the server's two counts can't be matched.
 */
export const billsLine = (paid: number, due: number): string =>
  due > 0 ? `${count(due, "bill")} due this period · ${paid} paid` : `${count(paid, "bill")} paid this period`;

export type ReviewHistoryRow = { period: ReviewPeriod; offset: number; label: string };

const HISTORY_LENGTH = 12;

/** Enumerable calendar dates, not a paginated list — a review for any of these is computed
 *  fresh the moment it's opened. Newest first, from the period that just closed back to the
 *  one `firstDay` (`YYYY-MM-DD`) falls in, so a new account lists no empty periods (gaps row
 *  285); at most 12. Null `firstDay` (not known yet) lists all 12. */
const listReviews = (period: ReviewPeriod, firstDay: string | null): ReviewHistoryRow[] => {
  const rows: ReviewHistoryRow[] = [];
  for (let offset = -1; rows.length < HISTORY_LENGTH; offset--) {
    const end = rangeBounds(period, offset).endDate;
    if (firstDay && end && end < firstDay) break;
    rows.push({ period, offset, label: rangeNavLabel(period, offset) });
  }
  return rows;
};

export const listReviewMonths = (firstDay: string | null = null): ReviewHistoryRow[] => listReviews("month", firstDay);

export const listReviewWeeks = (firstDay: string | null = null): ReviewHistoryRow[] => listReviews("week", firstDay);

/** The account's first day, `YYYY-MM-DD` in its zone: the day it was made, or its oldest
 *  transaction when that is earlier (a restored backup, an entry dated back), as investment
 *  history starts at a holding's earliest record. Until the transactions read answers (slow,
 *  or offline with no saved copy) it is the sign-up day alone, so a new account never lists
 *  twelve empty periods (gaps row 285). Null only when neither is known. */
export const useHistoryStart = (): string | null => {
  const createdAt = useSession((s) => s.user?.createdAt ?? null);
  const zone = useAppZone();
  // The list is newest first: with one row a page, the last page is the oldest transaction.
  const head = useApiQuery<Paginated<ITransaction>>("/transactions?limit=1");
  const total = head.data?.total ?? 0;
  const tail = useApiQuery<Paginated<ITransaction>>(total > 1 ? `/transactions?limit=1&page=${total}` : null);
  const oldest = !head.data || total === 0 ? null : total === 1 ? head.data.items[0] : tail.data?.items[0];
  const days = [createdAt, oldest?.occurredAt].filter((d): d is string => !!d).map((d) => dayKey(new Date(d), zone));
  return days.length ? days.sort()[0] : null;
};
