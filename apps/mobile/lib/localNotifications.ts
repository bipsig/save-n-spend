import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { IAccount, IBill, IGoal, INotification, INotificationPrefs, InsightsSummary, RecurringSuggestionsPayload } from "@save-n-spend/types";
import { get } from "@/lib/api";
import {
  billNotice,
  compose,
  dailyNotice,
  goalDeadlineNotice,
  goalMilestoneNotice,
  investmentNotice,
  monthlyNotice,
  owedLine,
  recurringNotice,
  topOf,
  weeklyNotice,
  type Notice,
  type TopCategory,
} from "@/lib/bannerCopy";
import { useSettings } from "@/store/settings";
import { calendarDate, calendarDaysBetween, dayKey, instantInZone, zonedParts } from "@/lib/zone";
import { daysUntilDue } from "@/lib/bills";
import { readJson, writeJson } from "@/lib/deviceStore";
import { MONTHS_LONG, shortDay } from "@/lib/format/months";

// Banners on the lock screen, scheduled by the phone rather than pushed to it.
//
// The reminder job on the server composes everything in the bell and would push it as well,
// but a SideStore build is re-signed with a free Apple ID and Apple grants `aps-environment`
// only to a paid team. The entitlement is stripped at install, APNs never issues a token, and
// so every push the server sends has nowhere to go — see registerForPush in lib/push.ts, which
// fails at exactly that step. A local notification needs neither entitlement nor token, and is
// the only way a banner reaches the Home Screen on this distribution.
//
// The cost is that the phone must know the copy before the moment arrives. Yesterday's totals
// are final, so the digest can be composed on launch and handed to iOS to deliver at six —
// but only if the app is opened at some point beforehand. A day it is never opened stays
// silent and the digest is in the bell alone.

/** Mirrors SEND_HOUR / DAILY_HOUR in the API's jobs/reminderJob.ts, so the banner arrives with
 *  the feed entry it belongs to rather than an hour off it. */
const DIGEST_HOUR = 18;
/** Mirrors SEND_HOUR: nothing reminds before it (bills, deadlines, repeating payments). */
const SEND_HOUR = 18;

/** Prefixed so a reschedule clears only what this module owns. */
const DAILY_ID = "local:dailySummary";
const WEEKLY_ID = "local:weeklySummary";
const MONTHLY_ID = "local:monthlySummary";
const INVESTMENT_ID = "local:revalueInvestments";

/** Mirror WEEKLY_HOUR / MONTHLY_HOUR / REVALUE_HOUR in the API's jobs/reminderJob.ts. */
const WEEKLY_HOUR = 19;
const MONTHLY_HOUR = 20;
const REVALUE_HOUR = 20;

/** Fallback lead when neither the bill nor the account's own prefs set one — matches the
 *  API's billReminderLead default. */
const BILL_LEAD_DEFAULT = 3;

/** Mirrors DEADLINE_WINDOW_DAYS in the API's jobs/reminderJob.ts. */
const DEADLINE_WINDOW_DAYS = 7;

type Summary = { income: number; expenses: number; savings: number; tripExpenses?: number };

/** "11 Sep" from a calendar date, the label the server's digest uses. Formatted in UTC because
 *  that is where a calendar date's fields live (see lib/zone.ts) — reading one back in the
 *  user's own zone names the day before, anywhere west of Greenwich. */
const dateLabel = shortDay;

/** "August 2026" from a calendar date, for the monthly digest's title. */
const monthLabel = (calendar: Date): string => `${MONTHS_LONG[calendar.getUTCMonth()]} ${calendar.getUTCFullYear()}`;

type Trigger = Notifications.NotificationTriggerInput;

/** At a given instant. The Android channel only matters there. */
const at = (date: Date): Trigger => ({
  type: Notifications.SchedulableTriggerInputTypes.DATE,
  date,
  ...(Platform.OS === "android" ? { channelId: "default" } : {}),
});

/**
 * Hands one banner to the OS. Privacy mode is read here, at the moment of handing over, so a
 * reschedule racing a toggle writes what the switch says now.
 */
const deliver = (identifier: string, notice: Notice, data: Record<string, unknown>, trigger: Trigger | null) =>
  Notifications.scheduleNotificationAsync({
    identifier,
    content: { ...compose(notice, { masked: useSettings.getState().privacyMode }), data },
    trigger,
  });

/** One re-plan's banners by identifier, handed to the OS together once every scheduler is
 *  done (`commit`). `sent` is the reminder key and fire time to remember once handed over. */
type Planned = { notice: Notice; data: Record<string, unknown>; trigger: Trigger | null; sent?: { key: string; firesAt: number } };
type Plan = Map<string, Planned>;

/** iOS keeps at most 64 pending local notifications and silently drops the rest. A few are
 *  left spare for the banners another path schedules. */
export const PENDING_CAP = 60;

const fireTimeOf = (trigger: Trigger | null): number => {
  const date = (trigger as { date?: Date | number } | null)?.date;
  return date instanceof Date ? date.getTime() : typeof date === "number" ? date : 0;
};

/**
 * The plan cut to what iOS will keep (gaps row 290). The worst case is the five digests and
 * nudges plus one reminder for every bill and goal inside its window, with no bound on either.
 * Banners shown at once don't wait in the queue and are always kept; of the rest, the digests
 * (`local:` ids) come first, then the soonest. A reminder cut here was never marked sent, so a
 * later plan offers it again.
 */
export const capPlan = <P extends { trigger: unknown }>(plan: Map<string, P>, cap: number = PENDING_CAP): Map<string, P> => {
  const timed = [...plan].filter(([, p]) => p.trigger !== null);
  if (timed.length <= cap) return plan;
  const kept = new Set(timed
    .sort(([a, pa], [b, pb]) => Number(b.startsWith("local:")) - Number(a.startsWith("local:")) || fireTimeOf(pa.trigger as Trigger) - fireTimeOf(pb.trigger as Trigger))
    .slice(0, cap)
    .map(([id]) => id));
  return new Map([...plan].filter(([id, p]) => p.trigger === null || kept.has(id)));
};

/** How long a person account's balance has to sit unchanged before the digest mentions it —
 *  long enough that it reads as "it's been a couple of weeks", not as nagging about a dinner
 *  split yesterday. */
const STALE_OWED_DAYS = 14;

/** Once a balance clears the two-week mark, nudge again on this cadence rather than every
 *  night. Both are pure functions of today's date, so nothing has to be persisted between
 *  launches to avoid repeating the same notification daily. */
const NUDGE_INTERVAL_DAYS = 7;

/** "11 Sep" from a real instant, in the account's own zone. Unlike `dateLabel` above, this
 *  is a moment (`Account.updatedAt`), not a calendar marker, so it reads in `zone` rather
 *  than UTC. */
const sinceLabel = (instant: Date, zone: string): string => shortDay(calendarDate(instant, zone));

/**
 * The one thing to say about a stale person balance tonight, if anything.
 *
 * `updatedAt` doubles as "since when this amount has stood" because Mongoose stamps it on
 * every write, including the `$inc` a transaction makes to `balance` — the closest thing to
 * real activity tracking without adding any. A rename would also bump it, which very rarely
 * happens to a person account and is an acceptable approximation rather than a reason to
 * track balance history separately.
 */
const owedNudge = (accounts: IAccount[], zone: string): string | null => {
  const today = calendarDate(new Date(), zone);

  const stale = accounts
    .filter((a) => a.type === "person" && a.balance !== 0 && a.updatedAt)
    .map((a) => ({
      account: a,
      days: calendarDaysBetween(calendarDate(new Date(a.updatedAt!), zone), today),
    }))
    // The modulo only runs once the account has cleared the threshold, so it can never see
    // a negative "days since" and fire early.
    .filter(({ days }) => days >= STALE_OWED_DAYS && (days - STALE_OWED_DAYS) % NUDGE_INTERVAL_DAYS === 0)
    .sort((a, b) => b.days - a.days);

  if (stale.length === 0) return null;

  const { account } = stale[0];
  return owedLine(account.name, account.balance, sinceLabel(new Date(account.updatedAt!), zone));
};

/** Mirrors `wantsNotification` in the API's services/notificationService.ts. `=== true` rather
 *  than a default-on check because the daily one is opt-in on both sides: an account that has
 *  never touched the switch is not asking for 365 of these a year. */
const wantsDailySummary = (prefs: INotificationPrefs | undefined): boolean =>
  prefs?.enabled !== false && prefs?.dailySummary === true;

/** Opt-in like the daily digest — 52 of these a year is still a lot to default someone into. */
const wantsWeeklySummary = (prefs: INotificationPrefs | undefined): boolean =>
  prefs?.enabled !== false && prefs?.weeklySummary === true;

/** On by default, unlike its siblings — twelve a year is a fair assumption, matching the
 *  server's own `monthlySummary !== false`. */
const wantsMonthlySummary = (prefs: INotificationPrefs | undefined): boolean =>
  prefs?.enabled !== false && prefs?.monthlySummary !== false;

/** Bills have no switch of their own server-side either — only the master one gates them. */
const wantsBillReminders = (prefs: INotificationPrefs | undefined): boolean =>
  prefs?.enabled !== false;

/** Shared by goal deadlines and milestones, same as the server's `goalMilestones` switch. */
const wantsGoalNotifications = (prefs: INotificationPrefs | undefined): boolean =>
  prefs?.enabled !== false && prefs?.goalMilestones !== false;

/** Opt-in, same as the server's `investmentReminder === true`. */
const wantsInvestmentReminder = (prefs: INotificationPrefs | undefined): boolean =>
  prefs?.enabled !== false && prefs?.investmentReminder === true;

/**
 * Tonight's digest, if there is one to send.
 *
 * Only ever schedules for today: tomorrow's digest covers today, and today's totals are still
 * moving. Returns the instant it was scheduled for, or null if there was nothing to schedule.
 */
const scheduleDailySummary = async (
  plan: Plan,
  prefs: INotificationPrefs | undefined,
  zone: string,
  accounts: IAccount[],
): Promise<Date | null> => {
  if (!wantsDailySummary(prefs)) return null;

  const { year, month, day } = zonedParts(new Date(), zone);
  const fireAt = instantInZone(zone, year, month, day, DIGEST_HOUR, 0);

  // Six has already gone. iOS drops a past date silently, and the server has either sent the
  // feed entry or is about to, so there is nothing useful to do until tomorrow's launch.
  if (fireAt.getTime() <= Date.now()) return null;

  // Built from the zone's own y/m/d, so "yesterday" is yesterday where the user is rather than
  // wherever UTC happens to be. A calendar date, not a moment.
  const yesterday = new Date(Date.UTC(year, month - 1, day) - 86_400_000);
  const key = yesterday.toISOString().slice(0, 10);

  // The endpoint clamps to zone-local day bounds server-side, so one key for both ends is
  // yesterday whole.
  const summary = await get<Summary>(`/transactions/summary?startDate=${key}&endDate=${key}&trips=entries`);
  const hadFlow = summary.income !== 0 || summary.expenses !== 0;

  // An empty day is the commonest day there is, and normally the server stays quiet on one
  // too — but a stale person balance is worth saying even on a day with nothing else to
  // report, so the two are checked independently rather than one gating the other.
  const notice = dailyNotice(dateLabel(yesterday), hadFlow ? summary : null, owedNudge(accounts, zone));
  if (!notice) return null;

  // Read by useNotificationBridge in lib/push.ts, which routes the tap and reloads the feed.
  // Insights has nothing to show on a flow-less night, so a nudge-only banner goes to the
  // accounts screen instead — see routeFor in lib/notifications.ts.
  plan.set(DAILY_ID, { notice, data: { link: { screen: hadFlow ? "insights" : "accounts" } }, trigger: at(fireAt) });

  return fireAt;
};

/**
 * Last Monday–Sunday's digest, sent only on the Monday it closes — mirrors the server's own
 * `weekday === 1` gate, since the content isn't final on any other day.
 */
const scheduleWeeklySummary = async (
  plan: Plan,
  prefs: INotificationPrefs | undefined,
  zone: string,
): Promise<void> => {
  if (!wantsWeeklySummary(prefs)) return;

  const today = calendarDate(new Date(), zone);
  if (today.getUTCDay() !== 1) return; // not Monday — nothing to close out yet

  const { year, month, day } = zonedParts(new Date(), zone);
  const fireAt = instantInZone(zone, year, month, day, WEEKLY_HOUR, 0);
  if (fireAt.getTime() <= Date.now()) return;

  // Today is Monday, so the week that just closed is the 7 days ending yesterday.
  const weekEnd = new Date(today.getTime() - 86_400_000);
  const weekStart = new Date(weekEnd.getTime() - 6 * 86_400_000);
  const startKey = weekStart.toISOString().slice(0, 10);
  const endKey = weekEnd.toISOString().slice(0, 10);

  const summary = await get<Summary>(`/transactions/summary?startDate=${startKey}&endDate=${endKey}&trips=entries`);
  if (summary.income === 0 && summary.expenses === 0) return;

  plan.set(WEEKLY_ID, { notice: weeklyNotice(dateLabel(weekStart), dateLabel(weekEnd), summary), data: { link: { screen: "insights" } }, trigger: at(fireAt) });
};

const lastMonthTop = async (): Promise<TopCategory | null> =>
  topOf((await get<InsightsSummary>("/insights?period=month&offset=-1&trips=entries")).byCategory);

/**
 * Last month's digest, sent only on the 1st — mirrors the server's own `day === 1` gate.
 */
const scheduleMonthlySummary = async (
  plan: Plan,
  prefs: INotificationPrefs | undefined,
  zone: string,
): Promise<void> => {
  if (!wantsMonthlySummary(prefs)) return;

  const { year, month, day } = zonedParts(new Date(), zone);
  if (day !== 1) return;

  const fireAt = instantInZone(zone, year, month, day, MONTHLY_HOUR, 0);
  if (fireAt.getTime() <= Date.now()) return;

  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const lastMonthEnd = new Date(monthStart.getTime() - 86_400_000);
  const lastMonthStart = new Date(Date.UTC(lastMonthEnd.getUTCFullYear(), lastMonthEnd.getUTCMonth(), 1));
  const startKey = lastMonthStart.toISOString().slice(0, 10);
  const endKey = lastMonthEnd.toISOString().slice(0, 10);

  const summary = await get<Summary>(`/transactions/summary?startDate=${startKey}&endDate=${endKey}&trips=entries`);
  if (summary.income === 0 && summary.expenses === 0) return;
  const top = await lastMonthTop().catch(() => null);

  plan.set(MONTHLY_ID, { notice: monthlyNotice(monthLabel(lastMonthStart), summary, top), data: { link: { screen: "insights" } }, trigger: at(fireAt) });
};

/**
 * The monthly "update your investment values" nudge, on the user's own chosen day of month —
 * mirrors the server's `day === investmentReminderDay` gate. Silent if there are no
 * investments to revalue. No content to precompute (no amounts), so unlike the digests it
 * just needs the right day and hour.
 */
const scheduleInvestmentReminder = async (
  plan: Plan,
  prefs: INotificationPrefs | undefined,
  zone: string,
  accounts: IAccount[],
): Promise<void> => {
  if (!wantsInvestmentReminder(prefs)) return;

  const { year, month, day } = zonedParts(new Date(), zone);
  if (day !== (prefs?.investmentReminderDay ?? 1)) return;

  const holdings = accounts.filter((a) => a.type === "investment" && !a.isArchived);
  if (holdings.length === 0) return;

  const fireAt = instantInZone(zone, year, month, day, REVALUE_HOUR, 0);
  if (fireAt.getTime() <= Date.now()) return;

  // `id: "revalue"` mirrors the server nudge — routeFor opens the hub's revalue sheet.
  plan.set(INVESTMENT_ID, { notice: investmentNotice(holdings.length), data: { link: { screen: "investments", id: "revalue" } }, trigger: at(fireAt) });
};

/**
 * A bill within its lead window notifies once, not once per relaunch that finds it still
 * there — the server gets this for free from a unique DB index; a local reschedule has no
 * such memory, so it keeps one itself, under the server's own dedupe key. The value is when
 * the banner fires (ms epoch; `true` from before 2.8.8 means it already did): one still to
 * come is planned again by the next reschedule, which cancels everything queued first. Never
 * pruned: a few dozen keys, a few dozen bytes each, is not worth the complexity of expiring them.
 */
const NOTIFIED_KEY = "sns.notifiedKeys";

type NotifiedMap = Record<string, true | number>;

/** Sent already, rather than waiting for its send hour. */
export const alreadySent = (value: true | number | undefined, now: number): boolean =>
  value === true || (typeof value === "number" && value <= now);

const alreadyNotified = async (key: string): Promise<boolean> => {
  const map = await readJson<NotifiedMap>(NOTIFIED_KEY);
  return alreadySent(map?.[key], Date.now());
};

/** Writes queue behind each other: the schedulers run in parallel, and two read-modify-writes of
 *  the one map at once would keep only the last, so the other banner repeats next time. */
let marking: Promise<void> = Promise.resolve();

const markNotified = (key: string, firesAt: number): Promise<void> => {
  const write = marking.then(async () => {
    const map = (await readJson<NotifiedMap>(NOTIFIED_KEY)) ?? {};
    map[key] = firesAt;
    await writeJson(NOTIFIED_KEY, map);
  });
  marking = write.catch(() => {});
  return write;
};

/**
 * When a bill, deadline or repeating-payment banner goes out (gaps row 176): the server sends
 * nothing before its send hour where the user is, so a morning launch waits for it rather than
 * firing "Rent due in 3 days" at 9. After that hour, at once, as the bell has it by then.
 */
export const reminderFireTime = (now: Date, zone: string): Date => {
  const { year, month, day } = zonedParts(now, zone);
  const sendHour = instantInZone(zone, year, month, day, SEND_HOUR, 0);
  return sendHour.getTime() > now.getTime() ? sendHour : now;
};

/** Plans a reminder for its fire time, to be remembered under its key once handed over. */
const planReminder = (plan: Plan, key: string, notice: Notice, data: Record<string, unknown>, zone: string): void => {
  const now = new Date();
  const fireAt = reminderFireTime(now, zone);
  plan.set(key, { notice, data, trigger: fireAt.getTime() > now.getTime() ? at(fireAt) : null, sent: { key, firesAt: fireAt.getTime() } });
};

/**
 * Bills already inside their reminder window, one banner per bill per due date, at the
 * server's send hour (`reminderFireTime`). Paying one before then reloads the accounts, which
 * re-plans everything (app/_layout.tsx), and its banner goes with the cancel.
 */
const scheduleBillReminders = async (
  plan: Plan,
  prefs: INotificationPrefs | undefined,
  zone: string,
): Promise<void> => {
  if (!wantsBillReminders(prefs)) return;

  let bills: IBill[];
  try {
    bills = await get<IBill[]>("/bills");
  }
  catch {
    return;
  }

  const now = new Date();
  for (const bill of bills) {
    // As the reminder job: a paid one-off is done; a recurring bill is reminded of by its due
    // date, which paying rolls forward, so "paid" on its row doesn't silence the next one.
    if ((bill.status === "paid" && !bill.recurring) || bill.pausedAt) continue;

    const due = new Date(bill.dueDate);
    const days = daysUntilDue(due, now, zone);
    const lead = bill.reminderDays ?? prefs?.billReminderLead ?? BILL_LEAD_DEFAULT;

    // Same three-way branch as the reminder job's remindBills, same dedupe key shape, same copy.
    const notice = billNotice({
      name: bill.name,
      amount: bill.amount,
      sip: !!bill.toInvestment,
      days,
      lead,
      on: dateLabel(calendarDate(due, zone)),
    });
    if (!notice) continue;

    // The reminder job's dedupe key, word for word.
    const key = `bill:${bill._id}:${notice.when}:${dayKey(due, zone)}`;
    if (await alreadyNotified(key)) continue;

    planReminder(plan, key, notice, { link: { screen: "bills", id: bill._id } }, zone);
  }
};

/**
 * Goals whose deadline has landed inside its 7-day lookahead — same window, copy and dedupe
 * shape as the reminder job's remindGoalDeadlines.
 */
const scheduleGoalDeadlines = async (
  plan: Plan,
  prefs: INotificationPrefs | undefined,
  zone: string,
): Promise<void> => {
  if (!wantsGoalNotifications(prefs)) return;

  let goals: IGoal[];
  try {
    goals = await get<IGoal[]>("/goals");
  }
  catch {
    return;
  }

  const now = new Date();
  for (const goal of goals) {
    if (!goal.deadline || goal.saved >= goal.target) continue;

    const due = new Date(goal.deadline);
    const days = daysUntilDue(due, now, zone);
    if (days < 0 || days > DEADLINE_WINDOW_DAYS) continue;

    const key = `goal:${goal._id}:deadline:${dayKey(due, zone)}`;
    if (await alreadyNotified(key)) continue;

    const notice = goalDeadlineNotice(goal.name, days, Math.max(goal.target - goal.saved, 0));
    planReminder(plan, key, notice, { link: { screen: "goals", id: goal._id } }, zone);
  }
};

/**
 * New repeating payments that aren't bills yet — mirrors the reminder job's remindRecurring.
 * Keyed by the set of suggestions, so it fires once per new find rather than every launch
 * the same ones are still waiting. No amounts in the copy, so privacy mode has nothing to hide.
 */
/** The server's `keysSignature` (services/recurringService), so this banner and the bell's row
 *  share one key; localNotifications.test.ts checks the two agree. */
export const keysSignature = (keys: string[]): string => {
  let h = 5381;
  for (const ch of [...keys].sort().join("|")) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
};

const scheduleRecurringFound = async (plan: Plan, prefs: INotificationPrefs | undefined, zone: string): Promise<void> => {
  if (prefs?.enabled === false) return;

  let expenses: RecurringSuggestionsPayload["expenses"];
  try {
    ({ expenses } = await get<RecurringSuggestionsPayload>("/recurring"));
  }
  catch {
    return;
  }
  if (expenses.length === 0) return;

  const key = `recurring:${keysSignature(expenses.map((p) => p.key))}`;
  if (await alreadyNotified(key)) return;

  planReminder(plan, key, recurringNotice(expenses.map((p) => p.title)), { link: { screen: "bills", id: "suggestions" } }, zone);
};

/** The 25/50/75/100% crossings a goal can hit, word for word the API's `checkGoalMilestone`. */
const MILESTONES = [25, 50, 75, 100];

/** Highest milestone `before → after` straddles, or null — at most one fire per contribution,
 *  same as the server's own alert. */
const crossedMilestone = (before: number, after: number, target: number): number | null => {
  if (target <= 0) return null;
  const beforePct = (before / target) * 100;
  const afterPct = (after / target) * 100;
  const crossed = MILESTONES.filter((m) => beforePct < m && afterPct >= m);
  return crossed.length ? crossed[crossed.length - 1] : null;
};

/**
 * Fired synchronously from ContributeSheet the moment a contribution crosses a milestone —
 * the server checks the same crossing inside `contributeGoal`, but its own push has nowhere
 * to land (see the module doc above), so this is the only copy that reaches the lock screen.
 * Never throws: a failed notification must not surface as a failed contribution.
 */
export const fireGoalMilestone = async (
  goal: { _id: string; name: string; saved: number; target: number },
  added: number,
  prefs: INotificationPrefs | undefined,
): Promise<void> => {
  if (!wantsGoalNotifications(prefs)) return;

  const after = Math.min(goal.saved + added, goal.target);
  const milestone = crossedMilestone(goal.saved, after, goal.target);
  if (milestone === null) return;

  try {
    const { granted } = await Notifications.getPermissionsAsync();
    if (!granted) return;

    await deliver(
      `local:goal:${goal._id}:milestone:${milestone}`,
      goalMilestoneNotice(goal.name, milestone, after, goal.target),
      { link: { screen: "goals", id: goal._id } },
      null,
    );
  }
  catch (err) {
    console.warn("[local] could not fire goal milestone", err);
  }
};

/**
 * The lock-screen twin of a budget alert the server just wrote to the bell (gaps row 87): its
 * own words, title-only with privacy on (the title names a percentage, never an amount). The
 * server already checked the Budget alerts switch; the primary switch silences banners here
 * as it silences push. Never throws.
 */
export const fireServerAlert = async (row: INotification, prefs: INotificationPrefs | undefined): Promise<void> => {
  if (prefs?.enabled === false) return;
  try {
    const { granted } = await Notifications.getPermissionsAsync();
    if (!granted) return;
    await deliver(`local:alert:${row._id}`, { title: row.title, body: row.body, privateBody: null }, { link: row.link ?? null }, null);
  }
  catch (err) {
    console.warn("[local] could not fire an alert", err);
  }
};

export type RescheduleInputs = {
  notificationPrefs: INotificationPrefs | undefined;
  zone: string;
  accounts: IAccount[];
};

/** What the last reschedule planned from, so a privacy toggle can plan again without the
 *  layout passing anything. Null while signed out, which keeps a toggle there a no-op. */
let lastInputs: RescheduleInputs | null = null;

/** What a plan reads from the inputs: the prefs, the zone, people's balances and since when
 *  (the owed nudge) and the holdings. Every balance is in it, so paying a bill still re-plans
 *  and its banner goes; a reload that changed nothing does not (gaps row 85). */
export const planInputsKey = ({ notificationPrefs, zone, accounts }: RescheduleInputs): string =>
  JSON.stringify([notificationPrefs ?? null, zone, accounts.map((a) => [a._id, a.type, a.balance, a.updatedAt ?? null, !!a.isArchived])]);

/**
 * Hands a finished plan to the OS: cancels only what is queued and no longer planned, then
 * schedules each planned banner, which replaces one queued under the same identifier. Nothing
 * re-planned is cancelled, so a cancel that lands late can't take a banner just added (gaps
 * row 199).
 */
const commit = async (planned: Plan): Promise<void> => {
  const plan = capPlan(planned);
  let queued: string[] | null = null;
  try {
    queued = (await Notifications.getAllScheduledNotificationsAsync()).map((r) => r.identifier);
  }
  catch {
    // Can't list what's queued: clear it all, as before 2.9.0.
  }
  if (queued === null) await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  else for (const id of queued) if (!plan.has(id)) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});

  for (const [identifier, { notice, data, trigger, sent }] of plan) {
    try {
      await deliver(identifier, notice, data, trigger);
      if (sent) await markNotified(sent.key, sent.firesAt);
    }
    catch (err) {
      console.warn(`[local] ${identifier} failed to schedule`, err);
    }
  }
};

/** Bumped by sign-out, so a plan still running for the account that left is dropped. */
let epoch = 0;

const planOnce = async ({ notificationPrefs, zone, accounts }: RescheduleInputs): Promise<void> => {
  const started = epoch;
  try {
    const { granted } = await Notifications.getPermissionsAsync();
    // registerForPush asks on every authed launch; if the answer was no there is nothing to
    // schedule into.
    if (!granted) return;

    // Each scheduler is isolated: several hit the network, and one failure must not drop the
    // banners of the others.
    const safe = async (label: string, fn: () => Promise<unknown>): Promise<void> => {
      try {
        await fn();
      }
      catch (err) {
        console.warn(`[local] ${label} failed to schedule`, err);
      }
    };

    const plan: Plan = new Map();
    await Promise.all([
      safe("daily", () => scheduleDailySummary(plan, notificationPrefs, zone, accounts)),
      safe("weekly", () => scheduleWeeklySummary(plan, notificationPrefs, zone)),
      safe("monthly", () => scheduleMonthlySummary(plan, notificationPrefs, zone)),
      safe("bills", () => scheduleBillReminders(plan, notificationPrefs, zone)),
      safe("goals", () => scheduleGoalDeadlines(plan, notificationPrefs, zone)),
      safe("investment", () => scheduleInvestmentReminder(plan, notificationPrefs, zone, accounts)),
      safe("recurring", () => scheduleRecurringFound(plan, notificationPrefs, zone)),
    ]);
    if (started === epoch) await commit(plan);
  }
  catch (err) {
    console.warn("[local] could not reschedule", err);
  }
};

let running: Promise<void> | null = null;
let pending: RescheduleInputs | null = null;

/**
 * Re-plans every local banner this app owns. Single-flight: a call while one runs waits for
 * it, then one more run plans from the latest inputs, so two plans never interleave (gaps
 * rows 85 and 199). A preference turned off in Settings takes effect on the next run.
 *
 * Never throws: a failed schedule must not break launch, and the bell has the same content
 * either way.
 */
export const rescheduleLocalNotifications = (inputs: RescheduleInputs): Promise<void> => {
  lastInputs = inputs;
  pending = inputs;
  running ??= (async () => {
    while (pending) {
      const take = pending;
      pending = null;
      await planOnce(take);
    }
    running = null;
  })();
  return running;
};

/** How long the account list has to settle before a re-plan: revaluing several holdings
 *  reloads it once per save. */
export const REPLAN_WAIT_MS = 1_500;

let debounce: ReturnType<typeof setTimeout> | null = null;

/** A re-plan once the inputs stop moving, for the layout's trigger. */
export const requestReschedule = (inputs: RescheduleInputs): void => {
  lastInputs = inputs;
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => {
    debounce = null;
    void rescheduleLocalNotifications(inputs);
  }, REPLAN_WAIT_MS);
};

/** Drops everything queued, for sign-out — the next account's evening is not this one's. */
export const clearLocalNotifications = async (): Promise<void> => {
  lastInputs = null;
  pending = null;
  epoch += 1;
  if (debounce) clearTimeout(debounce);
  debounce = null;
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  }
  catch {
    // Signing out must not be blockable.
  }
};

// A queued banner keeps the text it was scheduled with, so switching privacy mode re-plans
// them: a digest planned with figures loses them, and one planned without gets them back.
// Peeking is in-app only and never reaches the lock screen, so it doesn't count.
useSettings.subscribe((state, prev) => {
  if (state.privacyMode !== prev.privacyMode && lastInputs) void rescheduleLocalNotifications(lastInputs);
});
