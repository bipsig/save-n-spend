import { appZone, calendarToday } from "@/lib/zone";
import { formatCalendar } from "@/lib/format/date";
import { formatSpan, relativePeriod } from "@/lib/format/period";

// Time-range filter for the Activity feed. `all` means no bounds — the whole
// history. `offset` slides the window back whole periods (0 = current, -1 =
// previous, …).
//
// Every window is anchored on TODAY IN THE USER'S ZONE and then computed as plain calendar
// arithmetic, which is why the `Date.UTC` calls below are exact: after the anchor, none of
// these values is an instant — they are bare year/month/day triples on their way to becoming
// `YYYY-MM-DD` query strings, which the API turns back into the user's own midnights.
//
// The anchor is the load-bearing part: `new Date().getUTCDate()` is tomorrow after 6:30pm in
// India, so for five and a half hours every night "Today" would list a day that hadn't started.
export type RangeKey = "day" | "week" | "month" | "year" | "all";

export type RangeBounds = { startDate?: string; endDate?: string };

export const RANGES: { key: RangeKey; label: string }[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
  { key: "all", label: "All" },
];

/** For a range arriving as a navigation param, where anything could be in the string. */
export const isRangeKey = (value: unknown): value is RangeKey =>
  typeof value === "string" && RANGES.some((r) => r.key === value);

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

// Monday-start of the week containing `now`, shifted by `offset` weeks.
const weekStartDate = (now: Date, offset: number): Date => {
  const mondayOffset = (now.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - mondayOffset + offset * 7));
};

// The window for a range, shifted `offset` periods back (0 = current). The end is
// clamped to today, so the current period stops now while a past period spans its
// full length. endDate is inclusive (the API filters occurredAt <= end 23:59).
export const rangeBounds = (key: RangeKey, offset = 0): RangeBounds => {
  const now = calendarToday(appZone());
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  const today = isoDate(now);
  const clampEnd = (iso: string) => (iso < today ? iso : today);

  switch (key) {
    case "day": {
      const day = isoDate(new Date(Date.UTC(y, m, d + offset)));
      return { startDate: day, endDate: clampEnd(day) };
    }
    case "week": {
      const start = weekStartDate(now, offset);
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 6));
      return { startDate: isoDate(start), endDate: clampEnd(isoDate(end)) };
    }
    case "month": {
      const start = new Date(Date.UTC(y, m + offset, 1));
      const end = new Date(Date.UTC(y, m + offset + 1, 0)); // last day of that month
      return { startDate: isoDate(start), endDate: clampEnd(isoDate(end)) };
    }
    case "year": {
      const start = new Date(Date.UTC(y + offset, 0, 1));
      const end = new Date(Date.UTC(y + offset, 11, 31));
      return { startDate: isoDate(start), endDate: clampEnd(isoDate(end)) };
    }
    case "all":
      return {};
  }
};

// Concrete label for the summary card and exported report headers ("August 2026", "4–10 Aug
// 2026", "2025", "All time"). Sentence case: both screens show it in Caps and the PDF letterhead
// uppercases it in CSS, so VoiceOver reads the words.
export const rangeLabel = (key: RangeKey, offset = 0): string => {
  const now = calendarToday(appZone());
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  switch (key) {
    case "day": {
      const dd = new Date(Date.UTC(y, m, d + offset));
      return formatCalendar(dd, "dayYear");
    }
    case "week": {
      const start = weekStartDate(now, offset);
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 6));
      return formatSpan(start, end, { year: "always" });
    }
    case "month": {
      return formatCalendar(new Date(Date.UTC(y, m + offset, 1)), "monthLong");
    }
    case "year":
      return `${y + offset}`;
    case "all":
      return "All time";
  }
};

/** How a window is written where it is shown (gaps row 96):
 *  - `title`: a heading or a control, `rangeNavLabel` ("This week", "September 2026").
 *  - `name`: the same inside a sentence, its relative names lower case ("this week", "all time").
 *  - `phrase`: after a noun, with the word a day or a span takes: "No transactions today",
 *    "… this week", "… on 12 Nov", "… in September 2026", "… at all".
 *  - `absolute`: dates only, for files, which are read after "this month" has moved on. */
export type PeriodForm = "title" | "name" | "phrase" | "absolute";

export const periodText = (key: RangeKey, offset: number, form: PeriodForm): string => {
  if (form === "title") return rangeNavLabel(key, offset);
  if (form === "absolute") return rangeLabel(key, offset);
  const named = relativePeriod(key, offset);
  if (form === "name") return named?.toLowerCase() ?? rangeNavLabel(key, offset);
  if (key === "all") return "at all";
  return named ? named.toLowerCase() : `${key === "day" ? "on" : "in"} ${rangeNavLabel(key, offset)}`;
};

// Friendly relative label for the period navigator, sentence case ("This month", "Last week",
// "Yesterday", "July 2026", "26 Oct – 1 Nov").
export const rangeNavLabel = (key: RangeKey, offset = 0): string => {
  const named = relativePeriod(key, offset);
  if (named) return named;

  const now = calendarToday(appZone());
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  switch (key) {
    case "day":
      return formatCalendar(new Date(Date.UTC(y, m, d + offset)), "day");
    case "week": {
      const start = weekStartDate(now, offset);
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 6));
      return formatSpan(start, end);
    }
    case "month":
      return formatCalendar(new Date(Date.UTC(y, m + offset, 1)), "monthLong");
    case "year":
      return `${y + offset}`;
    case "all":
      return "All time";
  }
};
