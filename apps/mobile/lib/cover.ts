// Returns and warranties on the phone (2.9.0, design 4): the quick choices and the dates they
// land on, how long is left in words, and each line the detail sheet and the list say. Pure,
// so node:test runs it; the screens pass in how to print a day. The API's services/coverMath
// holds the rules (limits, groups, reminders); these mirror its numbers.
import type { CoverItem, ITransaction } from "@save-n-spend/types";

export const RETURN_SOON_DAYS = 7;
export const WARRANTY_SOON_DAYS = 30;
export const RETURN_MAX_YEARS = 1;
export const WARRANTY_MAX_YEARS = 10;

export type DayFmt = {
  /** "Mon, 7 Dec". */
  weekday: (day: string) => string;
  /** "30 Nov 2027". */
  dayYear: (day: string) => string;
};

const DAY_MS = 86_400_000;
const index = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;
const key = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export const daysBetween = (from: string, to: string): number => Math.round(index(to) - index(from));

export const addDays = (day: string, n: number): string => new Date((index(day) + n) * DAY_MS).toISOString().slice(0, 10);

/** The same day `n` months on; a shorter month takes its last day (31 Aug + 6 months = 28 Feb). */
export const addMonths = (day: string, n: number): string => {
  const total = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + n;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return key(y, m, Math.min(Number(day.slice(8, 10)), new Date(Date.UTC(y, m, 0)).getUTCDate()));
};

export type Chip = { label: string; days?: number; months?: number };
export const RETURN_CHIPS: Chip[] = [{ label: "7 days", days: 7 }, { label: "10 days", days: 10 }, { label: "15 days", days: 15 }, { label: "30 days", days: 30 }];
export const WARRANTY_CHIPS: Chip[] = [{ label: "6 months", months: 6 }, { label: "1 year", months: 12 }, { label: "2 years", months: 24 }, { label: "3 years", months: 36 }];

/** The day a quick choice lands on, counted from the purchase day. */
export const chipDay = (purchaseDay: string, chip: Chip): string =>
  chip.days !== undefined ? addDays(purchaseDay, chip.days) : addMonths(purchaseDay, chip.months ?? 0);

/** The quick choice a stored date lands on, so a form opened again shows the chip it was set
 *  with rather than "Date…"; null for any other day. */
export const chipFor = (purchaseDay: string, chips: Chip[], day: string | null): Chip | null =>
  (day && purchaseDay ? chips.find((c) => chipDay(purchaseDay, c) === day) : undefined) ?? null;

/** The latest day each date can be (the API refuses later ones). */
export const lastDay = (purchaseDay: string, which: "returnBy" | "warrantyUntil"): string =>
  addMonths(purchaseDay, 12 * (which === "returnBy" ? RETURN_MAX_YEARS : WARRANTY_MAX_YEARS));

/** What's wrong with a date for this purchase, as the API says it, or null. */
export const dateProblem = (purchaseDay: string, which: "returnBy" | "warrantyUntil", day: string | null): string | null => {
  if (!day) return null;
  const label = which === "returnBy" ? "Return by" : "Warranty until";
  if (day < purchaseDay) return `${label} can't be before the purchase`;
  if (day > lastDay(purchaseDay, which)) return `${label} can be at most ${which === "returnBy" ? "a year" : "10 years"} after the purchase`;
  return null;
};

/** When the purchase day moves, a date set by a chip moves with it; a picked date stays. */
export const followPurchase = (newPurchaseDay: string, chip: Chip | null, day: string | null): string | null =>
  chip ? chipDay(newPurchaseDay, chip) : day;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A span in words: "1 year", "2 years 10 months", "6 months", "17 days". Whole months while
 *  there is at least one, days in the last month. */
export const spanWords = (from: string, to: string): string => {
  let months = 0;
  while (addMonths(from, months + 1) <= to) months += 1;
  const days = daysBetween(addMonths(from, months), to);
  if (months === 0) return plural(days, "day");
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [years ? plural(years, "year") : "", rest ? plural(rest, "month") : ""].filter(Boolean).join(" ");
  return parts;
};

/** "4 days left", "Last day", "1 year left", "2 years 10 months left". */
export const leftWords = (today: string, day: string): string => {
  const n = daysBetween(today, day);
  if (n === 0) return "Last day";
  if (n <= 31) return `${plural(n, "day")} left`;
  return `${spanWords(today, day)} left`;
};

/** A day as a row prints it: with its weekday when it's near, with the year when it's far. */
const near = (today: string, day: string, fmt: DayFmt) => (daysBetween(today, day) <= 60 ? fmt.weekday(day) : fmt.dayYear(day));

type Cover = Pick<ITransaction, "type" | "returnBy" | "warrantyUntil" | "returnedOn" | "refundId" | "refundOf" | "tripId" | "tripExpenseId">;

/** Whether a row can take a return or warranty date: an expense that isn't a trip row or a refund. */
export const canHaveCover = (t: Cover): boolean => t.type === "expense" && !t.tripId && !t.tripExpenseId && !t.refundOf;

export type CoverLine = { key: string; icon: "undo" | "shield" | "check"; title: string; aside?: string; tone: "warning" | "danger" | "success" | "dim"; progress?: number };

/**
 * The detail sheet's Cover block. `returnable` is whether "Mark returned" shows: a return window
 * that's still open. `purchaseDay` sizes the return bar (how much of the window has gone).
 */
export const coverLines = (t: Cover, today: string, purchaseDay: string, fmt: DayFmt, refundLine: string | null): { lines: CoverLine[]; returnable: boolean } | null => {
  if (!canHaveCover(t)) return null;
  if (t.returnedOn) {
    return { returnable: false, lines: [{ key: "returned", icon: "check", title: `Returned on ${fmt.weekday(t.returnedOn)}`, aside: refundLine ?? "No refund logged", tone: "success" }] };
  }
  if (!t.returnBy && !t.warrantyUntil) return null;
  const lines: CoverLine[] = [];
  const open = !!t.returnBy && t.returnBy >= today;
  if (t.returnBy && open) {
    const left = daysBetween(today, t.returnBy);
    const span = Math.max(1, daysBetween(purchaseDay, t.returnBy));
    lines.push({
      key: "return",
      icon: "undo",
      title: `Return by ${fmt.weekday(t.returnBy)}`,
      aside: leftWords(today, t.returnBy),
      tone: left === 0 ? "danger" : left <= RETURN_SOON_DAYS ? "warning" : "dim",
      progress: Math.min(1, Math.max(0, (span - left) / span)),
    });
  }
  if (t.warrantyUntil) {
    const left = daysBetween(today, t.warrantyUntil);
    lines.push(left >= 0
      ? { key: "warranty", icon: "shield", title: `Warranty until ${near(today, t.warrantyUntil, fmt)}`, aside: leftWords(today, t.warrantyUntil), tone: left <= WARRANTY_SOON_DAYS ? "warning" : "success" }
      : { key: "warranty", icon: "shield", title: `Warranty ended on ${near(today, t.warrantyUntil, fmt)}`, tone: "dim" });
  }
  if (t.returnBy && !open) lines.push({ key: "return", icon: "undo", title: `Return window closed on ${near(today, t.returnBy, fmt)}`, tone: "dim" });
  return { lines, returnable: open };
};

/** The list row's second line. */
export const listLine = (item: CoverItem, today: string, fmt: DayFmt): { text: string; tone: "warning" | "success" | "dim" } => {
  const { kind, day, daysLeft } = item.focus;
  switch (kind) {
    case "return":
      return { text: `Return by ${fmt.weekday(day)} · ${leftWords(today, day)}`, tone: daysLeft <= RETURN_SOON_DAYS ? "warning" : "dim" };
    case "warranty":
      return daysLeft <= WARRANTY_SOON_DAYS
        ? { text: `Warranty until ${fmt.weekday(day)} · ${daysLeft === 0 ? "last day" : plural(daysLeft, "day")}`, tone: "warning" }
        : { text: `Warranty until ${near(today, day, fmt)}`, tone: "dim" };
    case "returned":
      return { text: `Returned on ${fmt.weekday(day)} · ${item.transaction.refundId ? "refunded" : "no refund logged"}`, tone: "success" };
    case "returnClosed":
      return { text: `Return window closed on ${near(today, day, fmt)}`, tone: "dim" };
    case "warrantyEnded":
      return { text: `Warranty ended on ${near(today, day, fmt)}`, tone: "dim" };
  }
};

/** More's status for the row: "2 soon", or nothing. */
export const soonStatus = (soon: number): string | undefined => (soon > 0 ? `${soon} soon` : undefined);
