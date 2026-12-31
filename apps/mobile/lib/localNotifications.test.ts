import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "zustand/vanilla";
import type { IAccount, IBill, IGoal, INotificationPrefs } from "@save-n-spend/types";
import { fake, relaunch } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/localNotifications.test.ts
//
// The real scheduler against a fake expo-notifications: what each banner says with privacy mode
// on and off, and that switching it re-plans what's queued.

// Monday 16 Nov 2026, 10:30 in Kolkata: before every evening digest, and the weekly one's day.
const NOW = Date.parse("2026-11-16T05:00:00.000Z");
const IST = "Asia/Kolkata";

type Request = { identifier: string; content: { title: string; body?: string }; trigger: unknown };

// The 2.8.1 shape by default: no tripExpenses.
const world = (summary: Record<string, number> = { income: 0, expenses: 6_350_00, savings: -6_350_00 }) => {
  const scheduled: Request[] = [];
  let cancels = 0;
  const settings = createStore(() => ({ privacyMode: false, peeking: false }));
  const stored = new Map<string, unknown>();
  const bills: Partial<IBill>[] = [
    { _id: "b1", name: "Rent", amount: 28_000_00, dueDate: "2026-11-16T06:30:00.000Z", status: "pending", recurring: true, frequency: "monthly" },
    { _id: "b2", name: "Index SIP", amount: 5_000_00, dueDate: "2026-11-16T06:30:00.000Z", status: "pending", recurring: true, frequency: "monthly", toInvestment: "a9", pausedAt: "2026-11-10T06:30:00.000Z" },
  ];
  const goals: Partial<IGoal>[] = [
    { _id: "g1", name: "Goa trip", saved: 10_000_00, target: 30_000_00, deadline: "2026-11-19T06:30:00.000Z" },
  ];

  // What iOS holds queued. A cancel resolves at once but lands on a later turn, as a cancel
  // racing an add can on a device (gaps row 199).
  const queue = new Map<string, Request>();
  const late = (fn: () => void) => setImmediate(fn);
  let plans = 0;
  fake("expo-notifications", {
    SchedulableTriggerInputTypes: { DATE: "date" },
    getPermissionsAsync: async () => {
      plans++;
      return { granted: true };
    },
    getAllScheduledNotificationsAsync: async () => [...queue.values()],
    cancelAllScheduledNotificationsAsync: async () => {
      cancels++;
      late(() => queue.clear());
    },
    cancelScheduledNotificationAsync: async (id: string) => {
      cancels++;
      late(() => queue.delete(id));
    },
    scheduleNotificationAsync: async (request: Request) => {
      scheduled.push(request);
      if (request.trigger) queue.set(request.identifier, request);
      return request.identifier;
    },
  });
  fake("react-native", { Platform: { OS: "ios" } });
  fake("@/store/settings", { useSettings: settings });
  fake("@/store/session", { useSession: { getState: () => ({ user: null }) } });
  fake("@/lib/deviceStore", {
    readJson: async (key: string) => stored.get(key) ?? null,
    writeJson: async (key: string, value: unknown) => {
      stored.set(key, JSON.parse(JSON.stringify(value)));
    },
  });
  fake("@/lib/api", {
    get: async (path: string) => {
      if (path.startsWith("/transactions/summary")) return summary;
      if (path === "/bills") return bills;
      if (path === "/goals") return goals;
      if (path === "/recurring") return { expenses: [], income: [] };
      throw new Error(`unexpected ${path}`);
    },
  });
  // lib/bills pulls in React hooks and the session; the scheduler needs only these two.
  const zone = require("./zone") as typeof import("./zone");
  fake("@/lib/bills", {
    daysUntilDue: (due: Date, now: Date, z: string) => zone.calendarDaysBetween(zone.calendarDate(now, z), zone.calendarDate(due, z)),
  });

  const local = require("./localNotifications") as typeof import("./localNotifications");
  const { formatMoneyExact } = require("./money") as typeof import("./money");
  return { local, settings, scheduled, queue, cancels: () => cancels, plans: () => plans, rs: formatMoneyExact };
};

const prefs: INotificationPrefs = { enabled: true, dailySummary: true, weeklySummary: true } as INotificationPrefs;
// Unchanged for exactly 14 days, so tonight's digest carries the owed nudge.
const accounts = [
  { _id: "p1", type: "person", name: "Ravi", balance: 1_250_00, isArchived: false, updatedAt: "2026-11-02T06:00:00.000Z" },
] as unknown as IAccount[];
const inputs = { notificationPrefs: prefs, zone: IST, accounts };

/** Lets a reschedule started by a store change run to the end. */
const settle = async () => {
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
};
const last = (scheduled: Request[], id: string) => [...scheduled].reverse().find((r) => r.identifier === id);
const hasAmount = (r: Request | undefined) => `${r?.content.title} ${r?.content.body ?? ""}`.includes("₹");

before(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
after(() => mock.timers.reset());

test("privacy off: banners carry their amounts and the owed nudge", async () => {
  relaunch();
  const w = world();
  await w.local.rescheduleLocalNotifications(inputs);

  const daily = last(w.scheduled, "local:dailySummary");
  assert.equal(daily?.content.title, "15 Nov in review");
  assert.match(daily!.content.body!, new RegExp(`Spent ${w.rs(6_350_00)}`));
  assert.match(daily!.content.body!, new RegExp(`Ravi has owed you ${w.rs(1_250_00)} since 2 Nov`));
  assert.ok(hasAmount(last(w.scheduled, "local:weeklySummary")));
  assert.deepEqual(last(w.scheduled, "bill:b1:today:2026-11-16")?.content, {
    title: "Rent is due today",
    body: `${w.rs(28_000_00)} due today.`,
    data: { link: { screen: "bills", id: "b1" } },
  });
  assert.equal(last(w.scheduled, "goal:g1:deadline:2026-11-19")?.content.body, `${w.rs(20_000_00)} still to go.`);
  // As the reminder job: a SIP paused by archiving its holding is never reminded of (gaps row 6).
  assert.equal(w.scheduled.some((r) => r.identifier.startsWith("bill:b2:")), false);
});

test("digests: spending includes closed trips with no trips clause, and a trip-only day still gets one", async () => {
  relaunch();
  const w = world({ income: 1_20_000_00, expenses: 86_090_20, savings: 33_909_80, tripExpenses: 6_450_00 });
  await w.local.rescheduleLocalNotifications(inputs);
  const line = `Spent ${w.rs(86_090_20)}, earned ${w.rs(1_20_000_00)} — ${w.rs(33_909_80)} put aside.`;
  assert.equal(last(w.scheduled, "local:dailySummary")?.content.body, `${line} · Ravi has owed you ${w.rs(1_250_00)} since 2 Nov`);
  assert.equal(last(w.scheduled, "local:weeklySummary")?.content.body, line);

  w.settings.setState({ privacyMode: true });
  await settle();
  assert.equal(last(w.scheduled, "local:weeklySummary")?.content.body, "Your weekly summary is ready.");

  relaunch();
  const trips = world({ income: 0, expenses: 6_450_00, savings: -6_450_00, tripExpenses: 6_450_00 });
  await trips.local.rescheduleLocalNotifications({ ...inputs, accounts: [] });
  assert.equal(
    last(trips.scheduled, "local:dailySummary")?.content.body,
    `Spent ${trips.rs(6_450_00)}, earned ${trips.rs(0)} — ${trips.rs(6_450_00)} more than you earned.`,
  );
});

test("switching privacy on and off re-plans the queued digests, once each way", async () => {
  relaunch();
  const w = world();
  await w.local.rescheduleLocalNotifications(inputs);
  const before = w.plans();
  const firstRun = w.scheduled.length;

  w.settings.setState({ privacyMode: true });
  await settle();
  assert.equal(w.plans(), before + 1);
  assert.equal(last(w.scheduled, "local:dailySummary")?.content.body, "Your daily summary is ready.");
  assert.equal(last(w.scheduled, "local:weeklySummary")?.content.body, "Your weekly summary is ready.");
  // At 10:30 the bill and goal banners still wait for the send hour, so the re-plan queues
  // them again, masked now (gaps row 176).
  const replanned = w.scheduled.slice(firstRun).map((r) => r.identifier).sort();
  assert.deepEqual(replanned, ["bill:b1:today:2026-11-16", "goal:g1:deadline:2026-11-19", "local:dailySummary", "local:weeklySummary"]);
  assert.ok(w.scheduled.slice(firstRun).every((r) => !hasAmount(r)));

  // A peek is in-app only: nothing to re-plan.
  w.settings.setState({ peeking: true });
  w.settings.setState({ peeking: false });
  await settle();
  assert.equal(w.plans(), before + 1);

  w.settings.setState({ privacyMode: false });
  await settle();
  assert.equal(w.plans(), before + 2);
  assert.ok(hasAmount(last(w.scheduled, "local:dailySummary")));
});

test("a toggle before any plan, or after sign-out, schedules nothing", async () => {
  relaunch();
  const w = world();
  // Boot: the stored setting is read before the session is authed.
  w.settings.setState({ privacyMode: true });
  await settle();
  assert.equal(w.cancels(), 0);
  assert.equal(w.scheduled.length, 0);

  await w.local.rescheduleLocalNotifications(inputs);
  await w.local.clearLocalNotifications();
  const cancels = w.cancels();
  const count = w.scheduled.length;
  w.settings.setState({ privacyMode: false });
  await settle();
  assert.equal(w.cancels(), cancels);
  assert.equal(w.scheduled.length, count);
});

test("privacy on: bill and goal banners leave the amount out, title-only where nothing is left", async () => {
  relaunch();
  const w = world();
  w.settings.setState({ privacyMode: true });
  await w.local.rescheduleLocalNotifications(inputs);

  assert.deepEqual(last(w.scheduled, "bill:b1:today:2026-11-16")?.content, {
    title: "Rent is due today",
    data: { link: { screen: "bills", id: "b1" } },
  });
  assert.deepEqual(last(w.scheduled, "goal:g1:deadline:2026-11-19")?.content.title, "Goa trip is due in 3 days");
  assert.equal(last(w.scheduled, "goal:g1:deadline:2026-11-19")?.content.body, undefined);
  assert.equal(last(w.scheduled, "local:dailySummary")?.content.body, "Your daily summary is ready.");
  assert.ok(w.scheduled.every((r) => !hasAmount(r)));

  await w.local.fireGoalMilestone({ _id: "g1", name: "Goa trip", saved: 10_000_00, target: 30_000_00 }, 5_000_00, prefs);
  assert.deepEqual(last(w.scheduled, "local:goal:g1:milestone:50")?.content, {
    title: "Goa trip is 50% there",
    data: { link: { screen: "goals", id: "g1" } },
  });

  w.settings.setState({ privacyMode: false });
  await w.local.fireGoalMilestone({ _id: "g1", name: "Goa trip", saved: 15_000_00, target: 30_000_00 }, 8_000_00, prefs);
  assert.equal(last(w.scheduled, "local:goal:g1:milestone:75")?.content.body, `${w.rs(23_000_00)} of ${w.rs(30_000_00)} saved.`);
  await settle();
});

test("reminders wait for the server's send hour, under its dedupe keys, and go out once (gaps row 176)", async () => {
  relaunch();
  const w = world();
  await w.local.rescheduleLocalNotifications(inputs);
  const sixPm = Date.parse("2026-11-16T12:30:00.000Z");
  const bill = last(w.scheduled, "bill:b1:today:2026-11-16");
  const goal = last(w.scheduled, "goal:g1:deadline:2026-11-19");
  assert.equal((bill?.trigger as { date: Date }).date.getTime(), sixPm, "18:00 in Kolkata, not 10:30");
  assert.equal((goal?.trigger as { date: Date }).date.getTime(), sixPm);

  // After the send hour: at once, and remembered as sent, so the next launch says nothing.
  assert.equal(w.local.reminderFireTime(new Date(sixPm + 60_000), IST).getTime(), sixPm + 60_000);
  assert.equal(w.local.alreadySent(sixPm, sixPm - 1), false, "still to come: planned again");
  assert.equal(w.local.alreadySent(sixPm, sixPm), true);
  assert.equal(w.local.alreadySent(true, 0), true, "a 2.8.7 entry counts as sent");
});

test("the repeating-payment key is the reminder job's", async () => {
  relaunch();
  const w = world();
  const { keysSignature } = require("../../api/src/services/recurringService") as { keysSignature: (k: string[]) => string };
  for (const keys of [["netflix|64900"], ["b|2", "a|1"], []]) assert.equal(w.local.keysSignature(keys), keysSignature(keys));
});

// On the 16th, the account's revalue day: the one banner planned with no fetch before it.
const revalue = {
  ...inputs,
  notificationPrefs: { ...prefs, investmentReminder: true, investmentReminderDay: 16 } as INotificationPrefs,
  accounts: [...accounts, { _id: "h1", type: "investment", name: "Fund", balance: 1_000_00, isArchived: false, updatedAt: "2026-11-01T06:00:00.000Z" }] as unknown as IAccount[],
};

test("privacy toggled on and off quickly keeps the revalue banner queued, though cancels land late (gaps row 199)", async () => {
  relaunch();
  const w = world();
  await w.local.rescheduleLocalNotifications(revalue);
  await settle();
  assert.ok(w.queue.has("local:revalueInvestments"));
  for (const privacyMode of [true, false, true, false, true]) w.settings.setState({ privacyMode });
  await settle();
  assert.ok(w.queue.has("local:revalueInvestments"), "still queued after the last toggle");
  assert.ok(w.queue.has("local:dailySummary"));
  assert.equal(w.queue.get("local:dailySummary")?.content.body, "Your daily summary is ready.", "planned with the switch as it ends");
});

test("plans run one at a time, and a banner no longer planned is cancelled (gaps rows 85 and 199)", async () => {
  relaunch();
  const w = world();
  const runs = [w.local.rescheduleLocalNotifications(revalue), w.local.rescheduleLocalNotifications(revalue), w.local.rescheduleLocalNotifications(inputs)];
  await Promise.all(runs);
  await settle();
  assert.equal(w.plans(), 2, "the first, then one more from the latest inputs");
  assert.equal(w.queue.has("local:revalueInvestments"), false, "the last inputs have no holding");
  assert.ok(w.queue.has("local:dailySummary"));
});

test("the plan key ignores a reload that changed nothing and follows any balance (gaps row 85)", () => {
  relaunch();
  const w = world();
  const key = w.local.planInputsKey(inputs);
  assert.equal(w.local.planInputsKey({ ...inputs, accounts: accounts.map((a) => ({ ...a })) }), key);
  assert.notEqual(w.local.planInputsKey({ ...inputs, accounts: [{ ...accounts[0], balance: 1 }] }), key);
  assert.notEqual(w.local.planInputsKey({ ...inputs, zone: "Europe/London" }), key);
});

test("saves in a row cost one re-plan once they settle (gaps row 85)", async () => {
  relaunch();
  const w = world();
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: NOW });
  try {
    for (let i = 0; i < 5; i++) w.local.requestReschedule(inputs);
    mock.timers.tick(w.local.REPLAN_WAIT_MS - 1);
    assert.equal(w.plans(), 0);
    mock.timers.tick(1);
  }
  finally {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: NOW });
  }
  await settle();
  assert.equal(w.plans(), 1);
});

test("a budget alert from the bell reaches the lock screen in its own words, title-only with privacy on (gaps row 87)", async () => {
  relaunch();
  const w = world();
  const alert = { _id: "n1", userId: "u", type: "budgetExceeded", title: "Bills & Utilities is over budget", body: `${w.rs(1_150_00)} spent against a ${w.rs(1_000_00)} limit.`, link: { screen: "budget", id: "b9" }, readAt: null, createdAt: "2026-11-16T05:00:00.000Z" } as const;
  await w.local.fireServerAlert(alert, prefs);
  assert.deepEqual(last(w.scheduled, "local:alert:n1")?.content, { title: alert.title, body: alert.body, data: { link: alert.link } });
  assert.equal(last(w.scheduled, "local:alert:n1")?.trigger, null, "at once");

  w.settings.setState({ privacyMode: true });
  await w.local.fireServerAlert({ ...alert, _id: "n2" }, prefs);
  assert.deepEqual(last(w.scheduled, "local:alert:n2")?.content, { title: alert.title, data: { link: alert.link } });

  await w.local.fireServerAlert({ ...alert, _id: "n3" }, { ...prefs, enabled: false });
  assert.equal(last(w.scheduled, "local:alert:n3"), undefined, "the primary switch silences banners");
  await settle();
});

test("the plan never asks iOS to hold more than it keeps; digests and the soonest stay (gaps row 290)", () => {
  relaunch();
  const w = world();
  const plan = new Map<string, { trigger: { date: Date } | null }>();
  for (let i = 0; i < 80; i++) plan.set(`bill:${i}`, { trigger: { date: new Date(NOW + (80 - i) * 60_000) } });
  plan.set("local:dailySummary", { trigger: { date: new Date(NOW + 10 * 86_400_000) } });
  plan.set("bill:now", { trigger: null });
  const capped = w.local.capPlan(plan);
  assert.equal([...capped.values()].filter((p) => p.trigger !== null).length, w.local.PENDING_CAP);
  assert.ok(w.local.PENDING_CAP <= 64);
  assert.ok(capped.has("local:dailySummary"), "a digest is never cut");
  assert.ok(capped.has("bill:now"), "a banner shown at once never waits in the queue");
  assert.ok(capped.has("bill:79") && !capped.has("bill:0"), "the soonest reminders are kept");
  const small = new Map([["bill:1", { trigger: { date: new Date(NOW) } }]]);
  assert.equal(w.local.capPlan(small), small);
});
