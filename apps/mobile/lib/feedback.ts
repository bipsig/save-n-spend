import type { CreateFeedbackBody, FeedbackContext, FeedbackKind, FeedbackScreen, FeedbackStatus, IFeedback } from "@save-n-spend/types";
import type { BadgeTone } from "../components/ui/Badge";
import { screenTitles } from "../data/menu";
import { stableStringify } from "./idempotency";

// Report a problem (SNS-250): the pure half of the form, My reports and their badges.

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

export const KIND_COPY: Record<FeedbackKind, KindCopy> = {
  bug: {
    titlePlaceholder: "What went wrong?",
    bodyLabel: "What happened",
    bodyPlaceholder: "What did you do, what did you expect, and what happened instead?",
    bodyHint: "Leave out passwords and card numbers.",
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
    bodyHint: "Optional. Leave out passwords and card numbers.",
    screenLabel: "Which screen",
    send: "Send report",
    noun: "report",
  },
};

/** The screens a report can be about, in the order the picker lists them. */
export const SCREENS: { key: FeedbackScreen; label: string }[] = [
  { key: "home", label: screenTitles.home },
  { key: "activity", label: screenTitles.activity },
  { key: "insights", label: screenTitles.insights },
  { key: "budget", label: screenTitles.budget },
  { key: "bills", label: screenTitles.bills },
  { key: "cashFlow", label: screenTitles.cashFlow },
  { key: "goals", label: screenTitles.goals },
  { key: "investments", label: screenTitles.investments },
  { key: "trips", label: screenTitles.trips },
  { key: "cover", label: screenTitles.cover },
  { key: "reviews", label: screenTitles.reviews },
  { key: "accounts", label: screenTitles.accounts },
  { key: "categories", label: screenTitles.categories },
  { key: "settings", label: screenTitles.settings },
  { key: "addTransaction", label: "Add transaction" },
  { key: "signIn", label: "Signing in" },
  { key: "elsewhere", label: "Somewhere else" },
];

export const screenLabel = (key: FeedbackScreen | null | undefined): string | null =>
  SCREENS.find((s) => s.key === key)?.label ?? null;

// Route → screen. Detail routes count as the hub they hang off.
const ROUTES: [RegExp, FeedbackScreen][] = [
  [/^\/?(\(tabs\)\/?)?(index)?$/, "home"],
  [/^\/(\(tabs\)\/)?activity/, "activity"],
  [/^\/(\(tabs\)\/)?insights|^\/category-insights/, "insights"],
  [/^\/budget/, "budget"],
  [/^\/bills/, "bills"],
  [/^\/cash-flow/, "cashFlow"],
  [/^\/(goals|add-goal)/, "goals"],
  [/^\/investment/, "investments"],
  [/^\/trip/, "trips"],
  [/^\/warranties/, "cover"],
  [/^\/review/, "reviews"],
  [/^\/manage-accounts/, "accounts"],
  [/^\/manage-categories/, "categories"],
  [/^\/settings/, "settings"],
  [/^\/add-transaction/, "addTransaction"],
  [/^\/\(auth\)|^\/(login|register|welcome)/, "signIn"],
];

/** The screen a route path belongs to, or null when it isn't one the picker names. */
export const screenFromPath = (path: string | null | undefined): FeedbackScreen | null => {
  if (path == null) return null;
  const p = path.split("?")[0];
  return ROUTES.find(([re]) => re.test(p))?.[1] ?? null;
};

/** Which screen a new draft starts on: none for an idea, and Somewhere else for a crash on a
 *  screen the picker doesn't name, so the crash's prefill still shows one (gaps row 275). */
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
 *  (400 and up): an offline call (status 0) has no request log row, so its Ref finds nothing. */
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
  os: string;
  accountZone: string;
  deviceZone: string;
  /** The route the form was opened from. */
  fromPath: string | null;
  /** References of the last failed requests, newest first. */
  recentRefs: string[];
  privacyMode: boolean;
  /** The phone was offline at some point while the form was open. */
  wasOffline: boolean;
};

export type ContextItem = { key: ContextKey; label: string; value: string };

/** The items the sheet lists, device model first, each with what it will say. An item with
 *  nothing to say isn't listed. Recent errors only go with a bug. */
export const contextItems = (facts: DeviceFacts, kind: FeedbackKind): ContextItem[] => {
  const items: ContextItem[] = [];
  if (facts.model) items.push({ key: "model", label: "Device", value: facts.model });
  items.push({ key: "app", label: "App", value: facts.build ? `${facts.appVersion} (build ${facts.build})` : facts.appVersion });
  items.push({ key: "os", label: "System", value: facts.os });
  items.push({
    key: "timeZone", label: "Time zone",
    value: facts.deviceZone && facts.deviceZone !== facts.accountZone ? `Account ${facts.accountZone} · phone ${facts.deviceZone}` : facts.accountZone,
  });
  const from = screenLabel(screenFromPath(facts.fromPath));
  if (from) items.push({ key: "fromScreen", label: "Opened from", value: from });
  const refs = facts.recentRefs.slice(0, 3);
  if (kind === "bug" && refs.length) {
    items.push({ key: "recentRefs", label: "Recent errors", value: `${refs.length} · ${refs.map((r) => `Ref ${r}`).join(", ")}` });
  }
  const flags = [facts.privacyMode && "Privacy mode on", facts.wasOffline && "Was offline"].filter(Boolean);
  if (flags.length) items.push({ key: "settings", label: "Settings", value: flags.join(" · ") });
  return items;
};

/** The body's `context`: only the ticked items, an unticked one absent (never sent empty). */
export const contextBody = (facts: DeviceFacts, kind: FeedbackKind, unticked: readonly ContextKey[]): FeedbackContext => {
  const on = (key: ContextKey) => !unticked.includes(key) && contextItems(facts, kind).some((i) => i.key === key);
  const out: FeedbackContext = {};
  if (on("model") && facts.model) out.model = facts.model;
  if (on("app")) {
    out.appVersion = facts.appVersion;
    if (facts.build) out.build = facts.build;
  }
  if (on("os")) out.os = facts.os;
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

/** The one row on the form: "iPhone 17 Pro · 2.9.0 (28) · 5 more", or what's left of it. */
export const contextSummary = (facts: DeviceFacts, kind: FeedbackKind, unticked: readonly ContextKey[]): string => {
  const ticked = contextItems(facts, kind).filter((i) => !unticked.includes(i.key));
  if (!ticked.length) return "Nothing but your account";
  const short = (i: ContextItem) => (i.key === "app" ? (facts.build ? `${facts.appVersion} (${facts.build})` : facts.appVersion) : i.value);
  const head = ticked.slice(0, 2).map(short).join(" · ");
  return ticked.length > 2 ? `${head} · ${ticked.length - 2} more` : head;
};

export type ReportInput = FeedbackForm & {
  screen: FeedbackScreen | null;
  followsUp?: string | null;
  crashRef?: string | null;
};

/** The POST body: trimmed text, and nothing the user left out. */
export const reportBody = (input: ReportInput, context: FeedbackContext): CreateFeedbackBody => ({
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
  body: CreateFeedbackBody,
  make: () => string,
): { key: string; signature: string } => {
  const signature = stableStringify(body);
  if (held.key && (held.signature === null || held.signature === signature)) return { key: held.key, signature };
  return { key: make(), signature };
};

// ---- Statuses ---------------------------------------------------------------------------------

export const OPEN: readonly FeedbackStatus[] = ["received", "looking"];

/** The badge: "Fixed in 2.9.1" (an idea is "Added in"), and its tone. A won't-do is an answer,
 *  never an error, so it is a warning, not danger. */
export const statusLook = (r: Pick<IFeedback, "status" | "fixedIn" | "kind">): { label: string; tone: BadgeTone } => {
  switch (r.status) {
    case "looking": return { label: "Looking at it", tone: "info" };
    case "fixed": return { label: `${r.kind === "idea" ? "Added" : "Fixed"} in ${r.fixedIn ?? "the next update"}`, tone: "success" };
    case "wontDo": return { label: "Won't do", tone: "warning" };
    default: return { label: "Received", tone: "neutral" };
  }
};

/** What marks a report as changed since the user last opened it: its status change or reply. */
export const changeStamp = (r: Pick<IFeedback, "statusChangedAt" | "repliedAt">): string | null => {
  const stamps = [r.statusChangedAt, r.repliedAt].filter((s): s is string => !!s).sort();
  return stamps[stamps.length - 1] ?? null;
};

export type SeenMap = Record<string, string>;

export const isUnseen = (r: Pick<IFeedback, "_id" | "statusChangedAt" | "repliedAt">, seen: SeenMap): boolean => {
  const stamp = changeStamp(r);
  return stamp !== null && seen[r._id] !== stamp;
};

/** The More and Settings rows' value: "1 reply", "2 replies", or null. */
export const repliesLabel = (reports: IFeedback[], seen: SeenMap): string | null => {
  const n = reports.filter((r) => isUnseen(r, seen)).length;
  return n ? `${n} ${n === 1 ? "reply" : "replies"}` : null;
};

/** Open first, then closed, newest first in each. */
export const groupReports = (reports: IFeedback[]): { open: IFeedback[]; closed: IFeedback[] } => {
  const newest = [...reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { open: newest.filter((r) => OPEN.includes(r.status)), closed: newest.filter((r) => !OPEN.includes(r.status)) };
};

/** A follow-up's title: "Re: <title>", cut to fit. */
export const followUpTitle = (title: string): string =>
  (title.startsWith("Re: ") ? title : `Re: ${title}`).slice(0, TITLE_MAX);
