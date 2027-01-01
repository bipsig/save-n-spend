import { useCallback, useEffect } from "react";
import { create } from "zustand";
import type { HighlightScreen, HighlightSeverity, HighlightsPayload, IHighlight } from "@save-n-spend/types";
import type { ColorToken } from "@/theme";
import type { IconName } from "@/lib/icons";
import { useApiQuery } from "@/lib/query/useApiQuery";
import { adoptLegacy, perUser, SEEN_KEYS } from "@/lib/perUser";
import { useSession } from "@/store/session";
import { dayKey } from "@/lib/zone";

// The client half of Highlights. Like lib/health, everything judged is judged
// server-side — ranking, thresholds, copy — and everything here is presentation:
// a colour per severity, a route per screen, and which cards this phone has waved
// away. The client's job is to not disagree with the server.

/**
 * Severity → colour, mirroring Badge's palette so a card and a badge never argue.
 * Only `urgent` gets red: it is reserved for the one rule that predicts a payment
 * failing, and red everywhere is red nowhere.
 */
export const SEVERITY_COLOR: Record<HighlightSeverity, ColorToken> = {
  urgent: "danger",
  warning: "warning",
  notice: "info",
  win: "success",
};

export const SEVERITY_ICON: Record<HighlightSeverity, IconName> = {
  urgent: "budgetOver",
  warning: "budgetWarning",
  notice: "info",
  win: "budgetOk",
};

/** The chip label. One word — the title is where the actual news lives. */
export const SEVERITY_LABEL: Record<HighlightSeverity, string> = {
  urgent: "Act now",
  warning: "Watch",
  notice: "Note",
  win: "Win",
};

/**
 * screen → route. The server sends where a card should land semantically and this
 * map owns the paths, so a renamed route is a one-line change here rather than a
 * server deploy.
 */
export const SCREEN_ROUTE: Record<HighlightScreen, string> = {
  budgets: "/budget",
  bills: "/bills",
  goals: "/goals",
  health: "/health",
  activity: "/activity",
  investments: "/investments",
};

/** The human name for `screen`, spoken by accessibility labels ("Opens Budgets.") — kept
 *  alongside `SCREEN_ROUTE` so the two can never name a screen inconsistently. */
export const SCREEN_LABEL: Record<HighlightScreen, string> = {
  budgets: "Budgets",
  bills: "Bills",
  goals: "Goals",
  health: "Health",
  activity: "Activity",
  investments: "Investments",
};

// Dismissals.
// On the phone, per account (decision 16): which cards were waved away here stays off the
// server, which keeps the whole feature read-only there. A dismissal expires after a week — a card that still fires then
// has stayed true for a week, which is exactly when it has earned a second look.
// Month keys also roll the suppression naturally: a new month is a new key.

// Per account since 2.8.8 (lib/perUser, gaps row 185); before, one map for the phone.
const LEGACY_DISMISSED_KEY = "sns.dismissedHighlights";
const dismissedStore = perUser<DismissedMap>(SEEN_KEYS.highlights);
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

type DismissedMap = Record<string, number>; // highlight key → when it was waved away

const prune = (map: DismissedMap, now: number): DismissedMap =>
  Object.fromEntries(Object.entries(map).filter(([, at]) => now - at < DISMISS_FOR_MS));

// One copy for every screen showing highlights, read from the phone once per account: a card
// waved away on Home is gone on Insights too, and a dismissal on one can't write over another's.
type Dismissed = { userId: string | null; map: DismissedMap | null };
export const useDismissedHighlights = create<Dismissed>(() => ({ userId: null, map: null }));

/** Reads the account's dismissals into the shared copy, once; later calls for it do nothing. */
export const loadDismissed = async (userId: string): Promise<void> => {
  if (useDismissedHighlights.getState().userId === userId) return;
  useDismissedHighlights.setState({ userId, map: null });
  const stored = await adoptLegacy<DismissedMap>(SEEN_KEYS.highlights, userId, LEGACY_DISMISSED_KEY).catch(() => null);
  if (useDismissedHighlights.getState().userId !== userId) return;
  useDismissedHighlights.setState({ map: prune(stored ?? {}, Date.now()) });
};

/** Hides a card for a week on every screen and keeps that on the phone. Until the read
 *  finishes no card shows, so there is nothing to dismiss yet. */
export const dismissHighlight = (userId: string, key: string, now = Date.now()): void => {
  const { userId: owner, map } = useDismissedHighlights.getState();
  if (owner !== userId || map === null) return;
  // Pruned on every write, so the blob never accumulates months of expired keys.
  const next = prune({ ...map, [key]: now }, now);
  useDismissedHighlights.setState({ map: next });
  void dismissedStore.write(userId, next);
};

// Signing out clears the phone's copy (lib/perUser), so the shared one goes with it.
useSession.subscribe((s) => {
  if (!s.user) useDismissedHighlights.setState({ userId: null, map: null });
});

/** Whether the answer was worked out today in its own zone. A saved copy from an earlier day
 *  may no longer be true (a bill paid, a month turned). */
export const isFromToday = (payload: Pick<HighlightsPayload, "generatedAt" | "timeZone">, now = new Date()): boolean =>
  dayKey(new Date(payload.generatedAt), payload.timeZone) === dayKey(now, payload.timeZone);

/** The cards to show: today's answer only, less those waved away in the last week. */
export const visibleHighlights = (payload: HighlightsPayload | null, dismissed: DismissedMap, now = new Date()): IHighlight[] =>
  payload && isFromToday(payload, now)
    ? payload.highlights.filter((h) => !(now.getTime() - (dismissed[h.key] ?? -Infinity) < DISMISS_FOR_MS))
    : [];

// Most serious first: the badge wears the colour of the worst card behind it.
const SEVERITY_ORDER: HighlightSeverity[] = ["urgent", "warning", "notice", "win"];

/** The one card Insights keeps in its body: the top-ranked Act now card, since it predicts a
 *  payment failing (SNS-376). Every other card waits behind the header button. */
export const inlineHighlight = (highlights: readonly IHighlight[]): IHighlight | null =>
  highlights.find((h) => h.severity === "urgent") ?? null;

/** The Highlights button's badge: every live card, the inline one included, in the colour of
 *  the most serious. None while nothing is live. */
export const highlightsBadge = (highlights: readonly IHighlight[]): { count: number; tone: ColorToken } | null => {
  if (highlights.length === 0) return null;
  const worst = SEVERITY_ORDER.find((s) => highlights.some((h) => h.severity === s)) ?? "notice";
  return { count: highlights.length, tone: SEVERITY_COLOR[worst] };
};

/** What VoiceOver says for the Highlights button. */
export const highlightsButtonLabel = (count: number): string =>
  count > 0 ? `Highlights, ${count} this month` : "Highlights";

/** The empty state when no card is live: waved away, or nothing to say. Shared by /assistant
 *  and the Insights sheet. */
export const highlightsEmpty = (allDismissed: boolean): { title: string; subtitle: string } =>
  allDismissed
    ? { title: "All caught up", subtitle: "You've waved away everything current. Anything still true resurfaces in a week." }
    // Saying nothing is a valid good answer: padding this with weak observations is how it
    // would teach you to stop reading it.
    : { title: "All clear", subtitle: "Nothing needs your attention — spending is tracking where it usually does. New highlights appear as the month develops." };

export const useHighlights = () => {
  const { data, loading, refreshing, error, errorStatus, refetch, fetchedAt } = useApiQuery<HighlightsPayload>("/highlights?trips=entries");
  // Null until read; until then no card shows, so a freshly opened screen never flashes one
  // dismissed yesterday.
  const userId = useSession((s) => s.user?._id ?? null);
  const dismissed = useDismissedHighlights((s) => (s.userId === userId ? s.map : null));
  useEffect(() => {
    if (userId) void loadDismissed(userId);
  }, [userId]);

  const dismiss = useCallback((key: string) => {
    if (userId) dismissHighlight(userId, key);
  }, [userId]);

  const highlights = dismissed ? visibleHighlights(data, dismissed) : [];
  const today = data !== null && isFromToday(data) ? data.highlights.length : 0;

  return {
    /** Server order preserved — it is already ranked by rupees at stake. */
    highlights,
    /** True when cards exist but every one has been waved away, so the empty state
     *  can say "dismissed" rather than pretending the month is spotless. */
    allDismissed: dismissed !== null && today > 0 && highlights.length === 0,
    warmingUp: data?.warmingUp ?? null,
    loading: loading || (data !== null && dismissed === null),
    refreshing,
    error,
    errorStatus,
    refetch,
    fetchedAt,
    dismiss,
  };
};
