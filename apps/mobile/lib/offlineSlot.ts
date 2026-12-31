import { dayKey } from "@/lib/zone";

// Where lib/api.ts saves a GET's answer for offline use, and what of it. Pure, so it's tested
// under node (lib/offlineSlot.test.ts).

const SUMMARY = "/dashboard/summary";

const isSummary = (path: string) => path.split("?")[0] === SUMMARY;

/** One query parameter's value, or null. Not `URLSearchParams`: React Native's is partial. */
const param = (query: string, name: string): string | null => {
  const pair = query.split("&").find((p) => p.split("=")[0] === name);
  return pair === undefined ? null : decodeURIComponent(pair.slice(name.length + 1));
};

/** The Monday on or before `day`, as `YYYY-MM-DD`. */
const mondayOf = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
};

/**
 * The window a path's answer covers, counted from today in the account's zone, for a path
 * that asks for one relative to today ("this month", `offset=-1`). Null for every other path.
 */
export const windowOf = (path: string, now: Date, zone: string): string | null => {
  const [base, query = ""] = path.split("?");
  const day = dayKey(now, zone);
  const by = (period: string | null): string | null => {
    switch (period) {
      case "day": return day;
      case "week": return mondayOf(day);
      case "year": return day.slice(0, 4);
      case "all": return null;
      default: return day.slice(0, 7);
    }
  };
  if (base === "/insights" || base.startsWith("/insights/category/") || base === "/reviews") return by(param(query, "period") ?? "month");
  if (base === SUMMARY) return by(param(query, "period"));
  if (base === "/budgets") return param(query, "month") !== null ? null : day.slice(0, 7);
  if (base === "/cash-flow" || base === "/dashboard/insights" || base === "/dashboard/health") return day.slice(0, 7);
  return null;
};

/**
 * The key a GET's answer is saved under. Home's summary is asked with `since` (the previous
 * open), new on every launch, so it's saved without it. A path relative to today is saved
 * under the window it covered (`windowOf`), so "this month" opened on 31 Oct and read back
 * offline on 1 Nov finds nothing rather than October labelled November (gaps row 91).
 * Without a zone the window is left out.
 */
export const offlinePath = (path: string, now: Date = new Date(), zone?: string): string => {
  let key = path;
  if (isSummary(path)) {
    const [base, query = ""] = path.split("?");
    const rest = query.split("&").filter((p) => p && !p.startsWith("since="));
    key = rest.length ? `${base}?${rest.join("&")}` : base;
  }
  const window = zone ? windowOf(path, now, zone) : null;
  return window ? `${key}#${window}` : key;
};

/**
 * Where 2.8.6 to 2.8.9 saved a path relative to today: the same key with no window. Read once a
 * windowed key misses, so the first offline launch after updating still has Home's copy (gaps
 * row 208), and served only if it was fetched inside today's window. Null for a path with no
 * window, whose key never changed.
 */
export const unwindowedSlot = (path: string, now: Date, zone: string): { key: string; window: string } | null => {
  const window = windowOf(path, now, zone);
  return window ? { key: offlinePath(path), window } : null;
};

/** The saved summary leaves out "Since you last opened": its figures belong to the `since` it
 *  was asked with, not to the launch that reads it back. Without it Home hides that card. */
export const offlineData = (path: string, data: unknown): unknown => {
  if (!isSummary(path) || !data || typeof data !== "object" || !("sinceLastOpened" in data)) return data;
  const { sinceLastOpened: _digest, ...rest } = data as Record<string, unknown>;
  return rest;
};
