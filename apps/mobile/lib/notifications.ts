import type { INotification, NotificationLink, NotificationType } from "@save-n-spend/types";
import type { IconName } from "@/lib/icons";
import type { ChipTint } from "@/theme/gradients";

// The presentation half of notifications. The server sends what happened — a type and
// the composed copy — and this file decides what it looks like and where it leads.
//
// The split matters because the copy has to be written where the figures are (a cron
// tick at 6pm, with no app running), while the icon, the tint and the route belong to
// the client, which owns its own screens.

type Look = { icon: IconName; tint: ChipTint };

// Tints carry the same meaning they do everywhere else in the app: red is a problem,
// amber is a warning, green is progress, violet is neutral information.
export const LOOK: Record<NotificationType, Look> = {
  billReminder: { icon: "bills", tint: "blue" },
  billOverdue: { icon: "budgetOver", tint: "red" },
  budgetWarning: { icon: "budgetWarning", tint: "amber" },
  budgetExceeded: { icon: "budgetOver", tint: "red" },
  goalMilestone: { icon: "trophy", tint: "green" },
  goalDeadline: { icon: "flag", tint: "amber" },
  // The three digests share one look on purpose — they are the same kind of thing at
  // three cadences, and giving them three icons would imply a difference in what they
  // mean rather than in how often they arrive.
  dailySummary: { icon: "summary", tint: "violet" },
  weeklySummary: { icon: "summary", tint: "violet" },
  monthlySummary: { icon: "summary", tint: "violet" },
  revalueInvestments: { icon: "investments", tint: "teal" },
  recurringFound: { icon: "repeat", tint: "blue" },
  returnWindow: { icon: "undo", tint: "amber" },
  warrantyEnding: { icon: "shield", tint: "green" },
  feedbackUpdate: { icon: "chat", tint: "violet" },
};

const UNKNOWN_LOOK: Look = { icon: "bell", tint: "violet" };

/** A row's look. A kind newer than this app (gaps row 319) gets a plain bell, not a crash. */
export const lookFor = (type: string): Look =>
  Object.prototype.hasOwnProperty.call(LOOK, type) ? LOOK[type as NotificationType] : UNKNOWN_LOOK;

/** Server kinds with no scheduled local twin: they follow an expense, so the phone turns the
 *  bell row into its banner when it arrives (gaps row 87). */
export const BANNER_ON_ARRIVAL: readonly NotificationType[] = ["budgetWarning", "budgetExceeded"];

/** Rows of `items` to banner now: unread, of a kind above, and not in the feed as last loaded.
 *  Nothing on the first load of a session (`known` null), which only records what is there. */
export const freshAlerts = (known: ReadonlySet<string> | null, items: INotification[]): INotification[] =>
  known ? items.filter((n) => !known.has(n._id) && !n.readAt && BANNER_ON_ARRIVAL.includes(n.type)) : [];

/** Writes after which the server may have written a bell row: a spend, a paid bill, a goal
 *  contribution (gaps row 86). */
export const writeMayNotify = (path: string): boolean => /^\/(transactions|bills|goals)(\/|\?|$)/.test(path);

/** How long a burst of arriving notifications waits before the feed is read once (gaps row 314). */
export const ARRIVAL_RELOAD_MS = 400;

/** `fn` run once, `ms` after the last call of a burst; `cancel` drops a pending run. */
export const trailing = (fn: () => void, ms: number): { call: () => void; cancel: () => void } => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    call: () => {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        fn();
      }, ms);
    },
    cancel,
  };
};

/** How long after coming back to the app a tap waits for App Lock to decide whether it is due:
 *  the gate puts the lock up from the same return, a render later. */
export const LOCK_SETTLE_MS = 500;

/**
 * Whether a tapped notification may open its screen now (gaps row 270): only once the lock is
 * known to be down, with the app in front and settled, so nothing opens under the lock. Returns
 * how long to wait before asking again, or null to wait for the lock or the app to change.
 */
export const tapWait = (s: { locked: boolean | null; active: boolean; sinceActiveMs: number }): number | null => {
  if (s.locked !== false || !s.active) return null;
  return Math.max(0, LOCK_SETTLE_MS - s.sinceActiveMs);
};

/** The route's path as `usePathname` prints it, and its params. */
const splitRoute = (route: string): { path: string; params: Record<string, string> } => {
  const [path, query = ""] = route.split("?");
  const params = Object.fromEntries(query.split("&").filter(Boolean).map((pair) => {
    const [k, v = ""] = pair.split("=");
    return [k, decodeURIComponent(v)];
  }));
  return { path: path.replace(/\/\([^/]+\)/g, "") || "/", params };
};

/**
 * What a tap does from the screen on top (gaps row 276): a different screen is pushed; the same
 * screen is given the tap's params, or left as it is, rather than stacked a second time.
 */
export const tapNavigation = (current: string, route: string): { kind: "push" } | { kind: "setParams"; params: Record<string, string> } | { kind: "stay" } => {
  const { path, params } = splitRoute(route);
  if (path !== current) return { kind: "push" };
  return Object.keys(params).length ? { kind: "setParams", params } : { kind: "stay" };
};

/**
 * Where tapping a notification goes.
 *
 * The stored link names a screen rather than a path, so renaming a route here cannot orphan a
 * notification written months ago.
 */
export const routeFor = (link?: NotificationLink): "/bills" | "/bills?suggestions=1" | `/bills?focus=${string}` | "/budget" | `/budget?month=${string}` | "/goals" | `/goals?focus=${string}` | "/(tabs)/insights" | "/manage-accounts" | "/investments" | "/investments?revalue=1" | `/warranties?txn=${string}` | `/report-detail?id=${string}` | "/my-reports" | `/triage-detail?id=${string}` | "/triage" | null => {
  switch (link?.screen) {
    // The recurring-payments nudge (id: "suggestions") opens Bills with the review list up.
    // A bill's own reminder opens Bills scrolled to that bill (gaps row 174).
    case "bills":
      return link.id === "suggestions" ? "/bills?suggestions=1" : link.id ? `/bills?focus=${encodeURIComponent(link.id)}` : "/bills";
    // A budget alert opens the month its spend belongs to (gaps row 174); `month` is sent from 2.9.x.
    case "budget": {
      const month = (link as NotificationLink & { month?: string }).month;
      return month && /^\d{4}-\d{2}$/.test(month) ? `/budget?month=${month}` : "/budget";
    }
    case "goals": return link.id ? `/goals?focus=${encodeURIComponent(link.id)}` : "/goals";
    case "insights": return "/(tabs)/insights";
    case "accounts": return "/manage-accounts";
    // The revalue nudge (id: "revalue") lands with the update sheet already open; any other
    // investments link just opens the hub.
    case "investments": return link.id === "revalue" ? "/investments?revalue=1" : "/investments";
    // A return or warranty reminder (2.9.0) opens its purchase over the Warranties & returns list.
    case "transaction": return link.id ? `/warranties?txn=${encodeURIComponent(link.id)}` : null;
    // A report's status or reply changed (SNS-250).
    case "feedback": return link.id ? `/report-detail?id=${encodeURIComponent(link.id)}` : "/my-reports";
    // A new report, to a triage account.
    case "triage": return link.id ? `/triage-detail?id=${encodeURIComponent(link.id)}` : "/triage";
    default: return null;
  }
};
