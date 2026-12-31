/** The three kinds a reader can ask for. Balance corrections are never one of them —
 *  the server leaves them out of Activity entirely (see `filterTransactions`). */
export type FeedType = "income" | "expense" | "transfer";

export type FeedParams = {
  startDate?: string;
  endDate?: string;
  /** Multi-select — joined into one comma-separated query param; the server expands
   *  each selected category to include its own children. */
  category?: string[];
  /** Multi-select — matches a transaction whose `account` OR `toAccount` is any of these. */
  account?: string[];
  type?: FeedType;
  search?: string;
};

export const buildQuery = (params: Record<string, string | number | undefined>): string => {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join("&");
  return query ? `?${query}` : "";
};

/** Activity's filters as query params, shared by the list and its summary card so the card
 *  is always asked about exactly the rows beneath it. */
export const feedFilters = (params: FeedParams): Record<string, string | undefined> => ({
  startDate: params.startDate,
  endDate: params.endDate,
  category: params.category?.length ? params.category.join(",") : undefined,
  account: params.account?.length ? params.account.join(",") : undefined,
  type: params.type,
  search: params.search,
  // Everyday rows and one row per closed trip on its close day, never a trip's own rows.
  trips: "entries",
});

const TYPE_WORD: Record<FeedType, string> = { income: "Income", expense: "Expenses", transfer: "Transfers" };

/** Activity's filters in words for the export sheet and file: "Expenses · Food, Travel · HDFC
 *  · “rent”". Null when nothing narrows the list. `names` turns a category or account id into
 *  its name. */
export const filterSummary = (params: Omit<FeedParams, "startDate" | "endDate">, names: (id: string) => string | undefined): string | null => {
  const named = (ids?: string[]) => (ids?.length ? ids.map((id) => names(id) ?? "Unknown").join(", ") : null);
  const parts = [
    params.type ? TYPE_WORD[params.type] : null,
    named(params.category),
    named(params.account),
    params.search ? `“${params.search}”` : null,
  ].filter((p): p is string => !!p);
  return parts.length ? parts.join(" · ") : null;
};

/** The summary card's request. The path is also its offline-cache key (lib/api.ts), so each
 *  filter combination keeps its own last-known totals. */
export const summaryPath = (params: FeedParams): string => `/transactions/summary${buildQuery(feedFilters(params))}`;

/** Rows walked page by page, each once: rows sharing an `occurredAt` can straddle a page
 *  boundary and come back on both pages when a write lands between the two reads. The first
 *  copy keeps its place. */
export const uniqueById = <T extends { _id: string }>(rows: T[]): T[] => {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (seen.has(row._id)) continue;
    seen.add(row._id);
    out.push(row);
  }
  return out;
};
