import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

const r = require("@/lib/reminders") as typeof import("@/lib/reminders");
const ALL_ON = { breakfast: true, lunch: true, dinner: true, weighIn: true };
const IST = "Asia/Kolkata";
// Tuesday 29 Dec 2026, 08:30 in Kolkata. The next Sunday is 3 Jan 2027.
const TUE_0830 = new Date("2026-12-29T03:00:00Z");

const plan = (over: Partial<import("@/lib/reminders").PlanInputs> = {}) =>
  r.planReminders({ now: TUE_0830, zone: IST, prefs: ALL_ON, loggedToday: [], lastWeightDay: null, ...over });

test("a week ahead with everything on is 22 reminders at the ruled hours, never more", () => {
  const all = plan();
  assert.equal(all.length, 22);
  assert.equal(all.length, r.MAX_PLANNED);
  assert.equal(all[0].id, "snw:reminder:breakfast:2026-12-29");
  assert.equal(all[0].at.toISOString(), "2026-12-29T04:30:00.000Z"); // 10:00 IST
  const today = all.filter((p) => p.day === "2026-12-29").map((p) => [p.key, p.at.toISOString()]);
  assert.deepEqual(today, [
    ["breakfast", "2026-12-29T04:30:00.000Z"],
    ["lunch", "2026-12-29T09:30:00.000Z"], // 15:00
    ["dinner", "2026-12-29T15:30:00.000Z"], // 21:00
  ]);
  const weighIns = all.filter((p) => p.key === "weighIn");
  assert.deepEqual(weighIns.map((p) => [p.day, p.at.toISOString()]), [["2027-01-03", "2027-01-03T12:30:00.000Z"]]); // Sunday 18:00
  assert.equal(new Set(all.map((p) => p.day)).size, r.PLAN_DAYS);
  for (let i = 1; i < all.length; i += 1) assert.ok(all[i].at > all[i - 1].at, "soonest first");
});

test("logging a slot today drops only today's reminder for it", () => {
  const ids = plan({ loggedToday: ["lunch", "snack"] }).map((p) => p.id);
  assert.ok(!ids.includes("snw:reminder:lunch:2026-12-29"));
  assert.ok(ids.includes("snw:reminder:lunch:2026-12-30"));
  assert.ok(ids.includes("snw:reminder:breakfast:2026-12-29"));
  assert.equal(ids.length, 21);
});

test("times already gone today are not planned", () => {
  const at4pm = plan({ now: new Date("2026-12-29T10:30:00Z") });
  assert.deepEqual(at4pm.filter((p) => p.day === "2026-12-29").map((p) => p.key), ["dinner"]);
  // A week from now ends before next Tuesday's breakfast.
  assert.equal(at4pm.filter((p) => p.day === "2027-01-05").length, 0);
});

test("the weigh-in is skipped when a weight was added in the 6 days before it", () => {
  assert.equal(plan({ lastWeightDay: "2026-12-28" }).some((p) => p.key === "weighIn"), false);
  assert.equal(plan({ lastWeightDay: "2026-12-29" }).some((p) => p.key === "weighIn"), false);
  assert.equal(plan({ lastWeightDay: "2026-12-27" }).some((p) => p.key === "weighIn"), true);
});

test("only the switches that are on are planned", () => {
  const lunchOnly = plan({ prefs: { ...r.NO_REMINDERS, lunch: true } });
  assert.equal(lunchOnly.length, 7);
  assert.ok(lunchOnly.every((p) => p.key === "lunch"));
  assert.deepEqual(plan({ prefs: r.NO_REMINDERS }), []);
});

test("every day and hour is cut in the account's zone, DST included", () => {
  const ny = plan({ zone: "America/New_York", prefs: { ...r.NO_REMINDERS, lunch: true } });
  // 08:30 IST Tuesday is 22:00 Monday in New York: Monday's lunch is gone, Tuesday's is first.
  assert.equal(ny[0].day, "2026-12-29");
  assert.equal(ny[0].at.toISOString(), "2026-12-29T20:00:00.000Z");
  assert.equal(r.zonedInstant("2026-03-07", 10, "America/New_York").toISOString(), "2026-03-07T15:00:00.000Z");
  assert.equal(r.zonedInstant("2026-03-08", 10, "America/New_York").toISOString(), "2026-03-08T14:00:00.000Z");
  assert.equal(r.zonedInstant("2026-12-29", 21, IST).toISOString(), "2026-12-29T15:30:00.000Z");
});

test("a reminder says only which meal: one of four fixed lines, no digit, no hour on the screen", () => {
  const bodies = new Set(Object.values(r.REMINDER_BODY));
  assert.equal(bodies.size, 4);
  for (const p of plan()) assert.ok(bodies.has(p.body), p.body);
  for (const line of [...bodies, ...Object.values(r.REMINDER_WHEN)]) {
    assert.doesNotMatch(line, /\d/, line);
    assert.doesNotMatch(line, /\b(am|pm|o'clock)\b/i, line);
  }
});

test("a tap is followed only for a reminder of ours, to a fixed route", () => {
  assert.equal(r.reminderKeyOf({ reminder: "lunch" }), "lunch");
  assert.equal(r.reminderKeyOf({ reminder: "elsewhere" }), null);
  assert.equal(r.reminderKeyOf(null), null);
  assert.equal(r.REMINDER_ROUTE.lunch, "/food-entry?slot=lunch");
  assert.equal(r.REMINDER_ROUTE.weighIn, "/add-weight");
});

test("More's value counts the switches that are on", () => {
  assert.equal(r.remindersValue(r.NO_REMINDERS), "Off");
  assert.equal(r.remindersValue({ ...ALL_ON, weighIn: false }), "3 on");
});

// The phone half, with iOS faked: what is queued, and sign-out clearing it.
const queued = new Map<string, { body: string; date: Date }>();
let granted = true;
fake("expo-notifications", {
  setNotificationHandler: () => {},
  SchedulableTriggerInputTypes: { DATE: "date" },
  getPermissionsAsync: async () => ({ granted, canAskAgain: !granted }),
  requestPermissionsAsync: async () => ({ granted, canAskAgain: false }),
  getAllScheduledNotificationsAsync: async () => [...queued.keys()].map((identifier) => ({ identifier })),
  cancelScheduledNotificationAsync: async (id: string) => void queued.delete(id),
  cancelAllScheduledNotificationsAsync: async () => queued.clear(),
  scheduleNotificationAsync: async ({ identifier, content, trigger }: { identifier: string; content: { body: string }; trigger: { date: Date } }) =>
    void queued.set(identifier, { body: content.body, date: trigger.date }),
  addNotificationResponseReceivedListener: () => ({ remove: () => {} }),
  getLastNotificationResponseAsync: async () => null,
});
fake("expo-router", { router: { push: () => {} } });
fake("react-native", { AppState: { addEventListener: () => ({ remove: () => {} }) } });
fake("@/components/shell/AppLockGate", { useAppLock: () => false, withoutCover: (run: () => Promise<unknown>) => run() });
// The planner reads the real clock here, so the weights are relative to today.
const { addDays, todayIn } = require("@/lib/days") as typeof import("@/lib/days");
const TODAY = todayIn(IST);
let day = { meals: [{ slot: "lunch" }], weight: { day: TODAY } };
fake("@/lib/api/client", { get: async () => day });
const keychain = new Map<string, string>();
fake("expo-secure-store", {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
  deleteItemAsync: async (k: string) => void keychain.delete(k),
});
fake("@/store/session", (() => {
  const { create } = require("zustand") as typeof import("zustand");
  return { useSession: create(() => ({ tokens: { accessToken: "a", refreshToken: "r" } as unknown, user: { timeZone: IST } as unknown, status: "authed", consentCurrent: true })) };
})());

test("the queue follows the switches, skips what's logged, and sign-out clears it", async () => {
  const { useSession } = require("@/store/session") as { useSession: { setState: (s: object) => void } };
  const { useReminders } = require("@/store/reminders") as typeof import("@/store/reminders");
  const schedule = require("@/lib/reminderSchedule") as typeof import("@/lib/reminderSchedule");
  await useReminders.getState().hydrate();

  useReminders.getState().set("lunch", true);
  useReminders.getState().set("weighIn", true);
  await schedule.replanReminders();
  const ids = [...queued.keys()];
  assert.ok(ids.length > 0 && ids.length <= r.MAX_PLANNED);
  assert.ok(ids.every((id) => id.startsWith("snw:reminder:lunch:")), "lunch only: the weigh-in was skipped by today's weight");
  assert.equal(await schedule.scheduledCount(), ids.length);
  assert.deepEqual(JSON.parse(keychain.get("snw.reminders") ?? "{}"), { breakfast: false, lunch: true, dinner: false, weighIn: true });

  day = { meals: [], weight: { day: addDays(TODAY, -14) } };
  await schedule.replanReminders();
  assert.ok([...queued.keys()].some((id) => id.startsWith("snw:reminder:weighIn:")));

  useReminders.getState().set("lunch", false);
  useReminders.getState().set("weighIn", false);
  await schedule.replanReminders();
  assert.equal(queued.size, 0, "all off clears the queue");

  useReminders.getState().set("dinner", true);
  await schedule.replanReminders();
  assert.ok(queued.size > 0);
  useSession.setState({ tokens: null, user: null, status: "guest" });
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(queued.size, 0, "sign-out clears every reminder");

  granted = false;
  useSession.setState({ tokens: { accessToken: "a", refreshToken: "r" }, user: { timeZone: IST }, status: "authed" });
  await schedule.replanReminders();
  assert.equal(queued.size, 0, "nothing is queued without permission");
});
