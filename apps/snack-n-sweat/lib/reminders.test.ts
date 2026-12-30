import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

const r = require("@/lib/reminders") as typeof import("@/lib/reminders");
const MEALS_ON = { breakfast: true, lunch: true, dinner: true, weighIn: true, water: false };
const ALL_ON = { ...MEALS_ON, water: true };
const IST = "Asia/Kolkata";
// Tuesday 29 Dec 2026, 08:30 in Kolkata. The next Sunday is 3 Jan 2027.
const TUE_0830 = new Date("2026-12-29T03:00:00Z");

const plan = (over: Partial<import("@/lib/reminders").PlanInputs> = {}) =>
  r.planReminders({ now: TUE_0830, zone: IST, prefs: MEALS_ON, loggedToday: [], lastWeightDay: null, waterToday: 0, waterGoal: null, ...over });

test("a week ahead with every meal on is 22 reminders at the ruled hours", () => {
  const all = plan();
  assert.equal(all.length, 22);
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

test("a reminder says only which meal or water: one of five fixed lines, no digit, no hour on the screen", () => {
  const bodies = new Set(Object.values(r.REMINDER_BODY));
  assert.equal(bodies.size, 5);
  assert.equal(r.REMINDER_BODY.water, "Time for a glass of water?");
  for (const p of plan({ prefs: ALL_ON, waterToday: 3, waterGoal: 8 })) assert.ok(bodies.has(p.body), p.body);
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
  assert.equal(r.reminderKeyOf({ reminder: "water" }), "water");
  assert.equal(r.REMINDER_ROUTE.water, "/today");
});

test("water is three a day late morning to early evening, and everything on stays at 43, under iOS's 64", () => {
  const all = plan({ prefs: ALL_ON });
  assert.equal(all.length, 43);
  assert.equal(r.MAX_PLANNED, 43);
  assert.ok(r.MAX_PLANNED <= r.IOS_LIMIT);
  const water = all.filter((p) => p.key === "water");
  assert.equal(water.length, 3 * r.PLAN_DAYS);
  assert.deepEqual(water.filter((p) => p.day === "2026-12-29").map((p) => [p.id, p.at.toISOString()]), [
    ["snw:reminder:water:2026-12-29:11", "2026-12-29T05:30:00.000Z"], // 11:00 IST
    ["snw:reminder:water:2026-12-29:14", "2026-12-29T08:30:00.000Z"], // 14:00
    ["snw:reminder:water:2026-12-29:17", "2026-12-29T11:30:00.000Z"], // 17:00
  ]);
  assert.equal(new Set(all.map((p) => p.id)).size, all.length, "every id is its own");
  // Just after midnight the whole week still fits.
  assert.ok(plan({ prefs: ALL_ON, now: new Date("2026-12-28T18:31:00Z") }).length <= r.MAX_PLANNED);
});

test("reaching the water goal drops the rest of today's water, and only today's", () => {
  const at = (waterToday: number, waterGoal: number | null, now = TUE_0830) =>
    plan({ prefs: { ...r.NO_REMINDERS, water: true }, waterToday, waterGoal, now }).map((p) => p.id);
  assert.equal(at(7, 8).filter((id) => id.includes("2026-12-29")).length, 3, "one glass short");
  const reached = at(8, 8);
  assert.equal(reached.filter((id) => id.includes("2026-12-29")).length, 0);
  assert.ok(reached.includes("snw:reminder:water:2026-12-30:11"), "tomorrow's stay");
  assert.equal(reached.length, 3 * (r.PLAN_DAYS - 1));
  assert.equal(at(12, 8).filter((id) => id.includes("2026-12-29")).length, 0, "past the goal");
  // No goal, or a goal of nothing: never skipped, however much is logged.
  assert.equal(at(20, null).filter((id) => id.includes("2026-12-29")).length, 3);
  assert.equal(at(5, 0).filter((id) => id.includes("2026-12-29")).length, 3);
  assert.equal(r.hasWaterGoal(0), false);
  assert.equal(r.hasWaterGoal(null), false);
  assert.equal(r.hasWaterGoal(8), true);
  // At 15:30 only the early-evening one is left today.
  assert.deepEqual(at(2, 8, new Date("2026-12-29T10:00:00Z")).filter((id) => id.includes("2026-12-29")), ["snw:reminder:water:2026-12-29:17"]);
});

test("a /day reply from another day, such as yesterday's saved copy offline, counts as nothing logged", () => {
  const reply = (date: string) => ({
    date, kcal: { eaten: 900, target: 2000 }, burned: { kcal: 0, workouts: 0 }, streakDays: 3,
    meals: [{ slot: "breakfast" }, { slot: "lunch" }] as unknown as import("@snack-n-sweat/types").DayReply["meals"],
    workouts: { today: 0, week: 1, goal: null }, weight: { latestG: 70000, day: "2026-12-28", change30dG: null }, water: { glasses: 8, goal: 8 },
  });
  assert.deepEqual(r.dayFacts(reply("2026-12-29"), "2026-12-29"), { loggedToday: ["breakfast", "lunch"], lastWeightDay: "2026-12-28", waterToday: 8, waterGoal: 8 });
  const empty = { loggedToday: [], lastWeightDay: null, waterToday: 0, waterGoal: null };
  assert.deepEqual(r.dayFacts(reply("2026-12-28"), "2026-12-29"), empty);
  assert.deepEqual(r.dayFacts(null, "2026-12-29"), empty);
  // Yesterday's 8 of 8 and logged breakfast keep today's water and breakfast reminders.
  const kept = plan({ prefs: ALL_ON, ...r.dayFacts(reply("2026-12-28"), "2026-12-29") }).filter((p) => p.day === "2026-12-29").map((p) => p.key);
  assert.deepEqual(kept.filter((k) => k === "water").length, 3);
  assert.ok(kept.includes("breakfast"));
});

test("water hours are cut in the account's zone across a DST change", () => {
  const ny = plan({ zone: "America/New_York", prefs: { ...r.NO_REMINDERS, water: true }, now: new Date("2026-03-07T12:00:00Z") });
  const at = (day: string) => ny.filter((p) => p.day === day).map((p) => p.at.toISOString());
  assert.deepEqual(at("2026-03-07"), ["2026-03-07T16:00:00.000Z", "2026-03-07T19:00:00.000Z", "2026-03-07T22:00:00.000Z"]); // EST
  assert.deepEqual(at("2026-03-08"), ["2026-03-08T15:00:00.000Z", "2026-03-08T18:00:00.000Z", "2026-03-08T21:00:00.000Z"]); // EDT
});

test("More's value counts the switches that are on", () => {
  assert.equal(r.remindersValue(r.NO_REMINDERS), "Off");
  assert.equal(r.remindersValue({ ...MEALS_ON, weighIn: false }), "3 on");
  assert.equal(r.remindersValue(ALL_ON), "5 on");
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
fake("@/components/shell/AppLockGate", { withoutCover: (run: () => Promise<unknown>) => run() });
// The planner reads the real clock here, so the weights are relative to today.
const { addDays, todayIn } = require("@/lib/days") as typeof import("@/lib/days");
const TODAY = todayIn(IST);
let day: { date: string; meals: { slot: string }[]; weight: { day: string }; water?: { glasses: number; goal: number | null } } = { date: TODAY, meals: [{ slot: "lunch" }], weight: { day: TODAY }, water: { glasses: 0, goal: null } };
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
  assert.deepEqual(JSON.parse(keychain.get("snw.reminders") ?? "{}"), { breakfast: false, lunch: true, dinner: false, weighIn: true, water: false });

  day = { date: TODAY, meals: [], weight: { day: addDays(TODAY, -14) }, water: { glasses: 0, goal: null } };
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

test("the glass that reaches the water goal takes the rest of today's water reminders off the queue", async () => {
  const { useSession } = require("@/store/session") as { useSession: { setState: (s: object) => void } };
  const { useReminders } = require("@/store/reminders") as typeof import("@/store/reminders");
  const { createWaterQueue } = require("@/lib/water") as typeof import("@/lib/water");
  const schedule = require("@/lib/reminderSchedule") as typeof import("@/lib/reminderSchedule");
  granted = true;
  useSession.setState({ tokens: { accessToken: "a", refreshToken: "r" }, user: { timeZone: IST }, status: "authed" });
  useReminders.getState().set("dinner", false);
  useReminders.getState().set("water", true);
  const water = { glasses: 7, goal: 8 as number | null };
  day = { date: TODAY, meals: [], weight: { day: TODAY }, water };
  await schedule.replanReminders();
  const expected = (glasses: number) =>
    r.planReminders({ now: new Date(), zone: IST, prefs: { ...r.NO_REMINDERS, water: true }, loggedToday: [], lastWeightDay: TODAY, waterToday: glasses, waterGoal: 8 }).map((p) => p.id).sort();
  assert.deepEqual([...queued.keys()].sort(), expected(7));
  assert.ok(queued.size <= r.MAX_PLANNED);

  let idle!: () => void;
  const settled = new Promise<void>((done) => (idle = done));
  const queue = createWaterQueue(async (_day, glasses) => void (water.glasses = glasses), () => {}, () => idle());
  queue.push(TODAY, 8);
  await settled;
  await schedule.replanReminders();
  assert.deepEqual([...queued.keys()].sort(), expected(8));
  assert.ok(![...queued.keys()].some((id) => id.startsWith(`snw:reminder:water:${TODAY}:`)), "none left today");
  assert.ok([...queued.keys()].some((id) => id.startsWith(`snw:reminder:water:${addDays(TODAY, 1)}:`)), "tomorrow's stay");
  for (const { body } of queued.values()) assert.doesNotMatch(body, /\d/);
});

test("offline on a new morning, yesterday's saved /day doesn't take today's reminders off the queue", async () => {
  const { useReminders } = require("@/store/reminders") as typeof import("@/store/reminders");
  const schedule = require("@/lib/reminderSchedule") as typeof import("@/lib/reminderSchedule");
  useReminders.getState().set("lunch", true);
  useReminders.getState().set("water", true);
  day = { date: addDays(TODAY, -1), meals: [{ slot: "lunch" }], weight: { day: addDays(TODAY, -1) }, water: { glasses: 8, goal: 8 } };
  await schedule.replanReminders();
  const fresh = r.planReminders({ now: new Date(), zone: IST, prefs: { ...r.NO_REMINDERS, lunch: true, water: true }, loggedToday: [], lastWeightDay: null, waterToday: 0, waterGoal: null }).map((p) => p.id).sort();
  assert.deepEqual([...queued.keys()].sort(), fresh, "planned as if nothing were logged today");
  useReminders.getState().set("lunch", false);
});
