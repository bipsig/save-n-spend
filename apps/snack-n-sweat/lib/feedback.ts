import type { CreateReportBody, FeedbackContext, FeedbackKind, FeedbackScreen, FeedbackStatus, Report } from "@/lib/api/contract";
import type { BadgeTone } from "@/components/ui/Badge";
import { stableStringify } from "./idempotency";

// Report a problem (SNW-49), Save n Spend's lib/feedback.ts (SNS-250): the pure half of the
// form, My reports and their badges. What differs: Snack n Sweat's screens, the copy (health,
// not money), the device items as the mockup names them, and dates cut in the account's zone.

export const TITLE_MIN = 3;
export const TITLE_MAX = 100;
export const BODY_MAX = 2000;
export const BUG_BODY_MIN = 10;
/** The counters appear this close to the cap. */
export const TITLE_COUNTER_FROM = 80;
export const BODY_COUNTER_FROM = 1800;

export const KINDS: { key: FeedbackKind; label: string }[] = [
  { key: "bug", label: "Bug" },
  { key: "idea", label: "Idea" },
  { key: "other", label: "Other" },
];

type KindCopy = { titlePlaceholder: string; bodyLabel: string; bodyPlaceholder: string; bodyHint: string; screenLabel: string; send: string; noun: string };

const LEAVE_OUT = "Leave out passwords, and anything about your health you'd rather not send.";

export const KIND_COPY: Record<FeedbackKind, KindCopy> = {
  bug: {
    titlePlaceholder: "What went wrong?",
    bodyLabel: "What happened",
    bodyPlaceholder: "What did you do, what did you expect, and what happened instead?",
    bodyHint: LEAVE_OUT,
    screenLabel: "Which screen",
    send: "Send report",
    noun: "bug report",
  },
  idea: {
    titlePlaceholder: "What would you like?",
    bodyLabel: "What would it help you do?",
    bodyPlaceholder: "What would it help you do? A rough idea is fine.",
    bodyHint: "Optional. A rough idea is fine.",
    screenLabel: "Which part of the app",
    send: "Send idea",
    noun: "idea",
  },
  other: {
    titlePlaceholder: "What's it about?",
    bodyLabel: "Tell us more",
    bodyPlaceholder: "Tell us more.",
    bodyHint: `Optional. ${LEAVE_OUT}`,
    screenLabel: "Which screen",
    send: "Send report",
    noun: "report",
  },
};

/** The screens a report can be about, in the order the picker lists them (m3-design 4). */
export const SCREENS: { key: FeedbackScreen; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "food", label: "Food" },
  { key: "progress", label: "Progress" },
  { key: "more", label: "More" },
  { key: "addMeal", label: "Add a meal" },
  { key: "dishPicker", label: "Dish picker" },
  { key: "workout", label: "Workout" },
  { key: "weight", label: "Weight" },
  { key: "goals", label: "Goals" },
  { key: "account", label: "Account" },
  { key: "signIn", label: "Signing in" },
  { key: "elsewhere", label: "Somewhere else" },
];

export const screenLabel = (key: FeedbackScreen | null | undefined): string | null =>
  SCREENS.find((s) => s.key === key)?.label ?? null;

// Route pattern → screen. A screen opened from another counts as the one it belongs to.
const ROUTES: [RegExp, FeedbackScreen][] = [
  [/^\/(today)?$/, "today"],
  [/^\/food$/, "food"],
  [/^\/progress$/, "progress"],
  [/^\/more$/, "more"],
  [/^\/food-entry/, "addMeal"],
  [/^\/dish-picker/, "dishPicker"],
  [/^\/workout-entry/, "workout"],
  [/^\/add-weight/, "weight"],
  [/^\/(goals|nutrient-targets)/, "goals"],
  [/^\/(account|change-password|time-zone|delete-account)/, "account"],
  [/^\/(welcome|sign-in|sign-up)/, "signIn"],
];

/** The screen a route pattern (lib/errorReporting screenPattern) belongs to, or null when the
 *  picker doesn't name it. */
export const screenFromPath = (path: string | null | undefined): FeedbackScreen | null => {
  if (path == null) return null;
  const p = path.split("?")[0];
  return ROUTES.find(([re]) => re.test(p))?.[1] ?? null;
};

/** Which screen a new draft starts on: none for an idea, and Somewhere else for a crash on a
 *  screen the picker doesn't name, so the crash's prefill still shows one. */
export const draftScreen = (kind: FeedbackKind, from: string | null | undefined, crashRef: string | null | undefined): FeedbackScreen | null =>
  kind === "idea" ? null : screenFromPath(from) ?? (crashRef ? "elsewhere" : null);

export type FeedbackForm = { kind: FeedbackKind; title: string; body: string };
export type FormErrors = { title?: string; body?: string };

const visibleLength = (v: string): number => v.replace(/\p{Cf}/gu, "").trim().length;

/** What's wrong with the form, field by field; empty when it can be sent. */
export const formErrors = ({ kind, title, body }: FeedbackForm): FormErrors => {
  const errors: FormErrors = {};
  // The minimums count what you can see, as the server does: zero-width characters don't.
  if (visibleLength(title) < TITLE_MIN) errors.title = `Give it a title of at least ${TITLE_MIN} characters`;
  else if (title.trim().length > TITLE_MAX) errors.title = `Keep the title to ${TITLE_MAX} characters`;
  if (body.trim().length > BODY_MAX) errors.body = "Keep it to 2,000 characters";
  else if (kind === "bug" && visibleLength(body) < BUG_BODY_MIN) errors.body = `Say a little more: what you did and what happened (at least ${BUG_BODY_MIN} characters)`;
  return errors;
};

/** The last three failed calls' Refs, for a bug's "Recent errors". Only calls the server answered
 *  (400 and up): an offline call (status 0) has no server row, so its Ref finds nothing. */
export const failedRefs = (entries: readonly { requestId: string; status: number }[]): string[] =>
  entries.filter((e) => e.status >= 400).map((e) => e.requestId).filter((id) => /^[2-9A-HJKMNP-Z]{6}$/.test(id)).slice(0, 3);

/** "132 / 2000" once the text is near the cap, else null. */
export const counter = (text: string, max: number, from: number): string | null =>
  text.length >= from ? `${text.length} / ${max}` : null;

// ---- What's sent with a report --------------------------------------------------------------

export type ContextKey = "model" | "app" | "os" | "timeZone" | "fromScreen" | "recentRefs" | "settings";

export type DeviceFacts = {
  model: string | null;
  appVersion: string;
  build: string | null;
  /** "26.5" */
  osVersion: string;
  accountZone: string;
  deviceZone: string;
  /** The route pattern the form was opened from. */
  fromPath: string | null;
  /** References of the last failed requests, newest first. */
  recentRefs: string[];
  privacyMode: boolean;
  /** The phone was offline at some point while the form was open. */
  wasOffline: boolean;
};

export type ContextItem = { key: ContextKey; label: string; value: string };

const appValue = (facts: DeviceFacts) => (facts.build ? `${facts.appVersion} (${facts.build})` : facts.appVersion);

/** The items the sheet lists, device first, each with what it will say. An item with nothing to
 *  say isn't listed. Recent errors only go with a bug. Never a figure, a food or the phone's name. */
export const contextItems = (facts: DeviceFacts, kind: FeedbackKind): ContextItem[] => {
  const items: ContextItem[] = [];
  if (facts.model) items.push({ key: "model", label: "Device", value: facts.model });
  items.push({ key: "app", label: "App", value: appValue(facts) });
  items.push({ key: "os", label: "iOS", value: facts.osVersion });
  items.push({
    key: "timeZone", label: "Time zone",
    value: facts.deviceZone && facts.deviceZone !== facts.accountZone ? `${facts.accountZone} · phone ${facts.deviceZone}` : facts.accountZone,
  });
  const from = screenLabel(screenFromPath(facts.fromPath));
  if (from) items.push({ key: "fromScreen", label: "From", value: from });
  const refs = facts.recentRefs.slice(0, 3);
  if (kind === "bug" && refs.length) {
    items.push({ key: "recentRefs", label: "Recent errors", value: `${refs.length} · Ref ${refs.join(", ")}` });
  }
  if (facts.privacyMode && facts.wasOffline) items.push({ key: "settings", label: "Settings", value: "Privacy mode on · Was offline" });
  else if (facts.privacyMode) items.push({ key: "settings", label: "Privacy mode", value: "On" });
  else if (facts.wasOffline) items.push({ key: "settings", label: "Offline", value: "Was offline" });
  return items;
};

/** The body's `context`: only the ticked items, an unticked one absent (never sent empty). */
export const contextBody = (facts: DeviceFacts, kind: FeedbackKind, unticked: readonly ContextKey[]): FeedbackContext => {
  const listed = contextItems(facts, kind);
  const on = (key: ContextKey) => !unticked.includes(key) && listed.some((i) => i.key === key);
  const out: FeedbackContext = {};
  if (on("model") && facts.model) out.model = facts.model;
  if (on("app")) {
    out.appVersion = facts.appVersion;
    if (facts.build) out.build = facts.build;
  }
  if (on("os")) out.os = `iOS ${facts.osVersion}`;
  if (on("timeZone")) {
    out.timeZone = facts.accountZone;
    if (facts.deviceZone && facts.deviceZone !== facts.accountZone) out.deviceTimeZone = facts.deviceZone;
  }
  if (on("fromScreen") && facts.fromPath) out.fromScreen = facts.fromPath.slice(0, 120);
  if (on("recentRefs")) out.recentRefs = facts.recentRefs.slice(0, 3);
  if (on("settings")) {
    if (facts.privacyMode) out.privacyMode = true;
    if (facts.wasOffline) out.offline = true;
  }
  return out;
};

/** The one row on the form: "iPhone 17 · 0.2.0 (5) · 4 more", or what's left of it. */
export const contextSummary = (facts: DeviceFacts, kind: FeedbackKind, unticked: readonly ContextKey[]): string => {
  const ticked = contextItems(facts, kind).filter((i) => !unticked.includes(i.key));
  if (!ticked.length) return "Nothing but your account";
  const head = ticked.slice(0, 2).map((i) => i.value).join(" · ");
  return ticked.length > 2 ? `${head} · ${ticked.length - 2} more` : head;
};

export type ReportInput = FeedbackForm & {
  screen: FeedbackScreen | null;
  followsUp?: string | null;
  crashRef?: string | null;
};

/** The POST body: trimmed text, and nothing the user left out. */
export const reportBody = (input: ReportInput, context: FeedbackContext): CreateReportBody => ({
  kind: input.kind,
  title: input.title.trim(),
  ...(input.body.trim() ? { body: input.body.trim() } : {}),
  ...(input.screen ? { screen: input.screen } : {}),
  ...(Object.keys(context).length ? { context } : {}),
  ...(input.followsUp ? { followsUp: input.followsUp } : {}),
  ...(input.crashRef ? { crashRef: input.crashRef } : {}),
});

/** The Idempotency-Key for a send. A draft keeps its key and the body it went with, so a retry
 *  after a lost reply, even after the app was closed, sends the same key; a changed body is a
 *  new report and gets a new one. */
export const draftKey = (
  held: { key: string | null; signature: string | null },
  body: CreateReportBody,
  make: () => string,
): { key: string; signature: string } => {
  const signature = stableStringify(body);
  if (held.key && (held.signature === null || held.signature === signature)) return { key: held.key, signature };
  return { key: make(), signature };
};

// ---- Statuses ---------------------------------------------------------------------------------

export const OPEN: readonly FeedbackStatus[] = ["received", "looking"];

/** The badge: "Fixed in 0.2.1" (an idea is "Added in"), and its tone. A won't-do is an answer,
 *  never an error, so it is a warning, not danger. */
export const statusLook = (r: Pick<Report, "status" | "fixedIn" | "kind">): { label: string; tone: BadgeTone } => {
  switch (r.status) {
    case "looking": return { label: "Looking at it", tone: "info" };
    case "fixed": return { label: `${r.kind === "idea" ? "Added" : "Fixed"} in ${r.fixedIn ?? "the next update"}`, tone: "success" };
    case "wontDo": return { label: "Won't do", tone: "warning" };
    default: return { label: "Received", tone: "neutral" };
  }
};

/** What marks a report as changed since the user last opened it: its status change or reply. */
export const changeStamp = (r: Pick<Report, "statusChangedAt" | "repliedAt">): string | null => {
  const stamps = [r.statusChangedAt, r.repliedAt].filter((s): s is string => !!s).sort();
  return stamps[stamps.length - 1] ?? null;
};

export type SeenMap = Record<string, string>;

export const isUnseen = (r: Pick<Report, "_id" | "statusChangedAt" | "repliedAt">, seen: SeenMap): boolean => {
  const stamp = changeStamp(r);
  return stamp !== null && seen[r._id] !== stamp;
};

/** The More row's sub-line: "1 reply", "2 replies", or null. */
export const repliesLabel = (reports: Report[], seen: SeenMap): string | null => {
  const n = reports.filter((r) => isUnseen(r, seen)).length;
  return n ? `${n} ${n === 1 ? "reply" : "replies"}` : null;
};

/** Open first, then closed, newest first in each. */
export const groupReports = (reports: Report[]): { open: Report[]; closed: Report[] } => {
  const newest = [...reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { open: newest.filter((r) => OPEN.includes(r.status)), closed: newest.filter((r) => !OPEN.includes(r.status)) };
};

/** A follow-up's title: "Re: <title>", cut to fit. */
export const followUpTitle = (title: string): string =>
  (title.startsWith("Re: ") ? title : `Re: ${title}`).slice(0, TITLE_MAX);

/** "29 Dec", cut in the account's zone (Save n Spend's formatInstant "day"). */
export const shortDay = (iso: string, timeZone: string): string =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone });

/** "SNW-62" or "62" → 62; empty → null; anything else → undefined (refused). */
export const ticketNumber = (text: string): number | null | undefined => {
  const t = text.trim().replace(/^SNW-/i, "");
  if (!t) return null;
  return /^\d{1,5}$/.test(t) ? Number(t) : undefined;
};
