import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WeekReview } from "@snack-n-sweat/types";
import { fake, ROOT_DIR } from "../test/node";

const keychain = new Map<string, string>();
fake("expo-secure-store", {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void keychain.set(k, v),
});
const files = new Map<string, string>();
fake("expo-file-system/legacy", {
  documentDirectory: "file:///docs/",
  getInfoAsync: async (p: string) => ({ exists: files.has(p) || [...files.keys()].some((f) => f.startsWith(p)) }),
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async (p: string) => files.get(p) ?? "",
  writeAsStringAsync: async (p: string, v: string) => void files.set(p, v),
});

const w = require("./weekReview") as typeof import("./weekReview");
const { healthText } = require("./format/health") as typeof import("./format/health");
const { noteStack } = require("./today") as typeof import("./today");
const { useSeen, seenKey } = require("@/store/seen") as typeof import("@/store/seen");
const cache = require("./offlineCache") as typeof import("./offlineCache");

const settle = () => new Promise((r) => setTimeout(r, 0));

const review = (patch: Partial<WeekReview> = {}): WeekReview => ({
  week: { start: "2026-12-21", end: "2026-12-27" },
  from: "2026-12-21",
  state: "full",
  goals: { kcalTarget: 2000, workoutsPerWeek: 4 },
  food: {
    loggedDays: 6, countedDays: 7, avgKcal: 1943,
    days: ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"].map((day) => ({ day, kcal: day === "2026-12-24" ? null : 1943 })),
  },
  workouts: {
    count: 3, minutes: 135, burnedKcal: 980, estimated: 3,
    items: [{ day: "2026-12-21", kind: "sport", sport: "badminton", minutes: 45, effort: "hard", kcalBurned: 410 }],
  },
  weight: { weighIns: 1, lastG: 71_200, lastDay: "2026-12-27", previousG: 71_600, previousDay: "2026-12-20", changeG: -400, firstEver: false },
  ...patch,
});

const firstWeek = (): WeekReview => review({
  from: "2026-12-23", state: "first",
  food: { loggedDays: 4, countedDays: 5, avgKcal: 1805, days: ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"].map((day) => ({ day, kcal: day === "2026-12-25" ? null : 1805 })) },
  workouts: { count: 1, minutes: 40, burnedKcal: 260, estimated: 1, items: [] },
  weight: { weighIns: 1, lastG: 74_000, lastDay: "2026-12-24", previousG: null, previousDay: null, changeG: null, firstEver: true },
});

test("last week is the Monday before this week's, in any day of the week and across a year end", () => {
  assert.equal(w.lastWeekStart("2026-12-28"), "2026-12-21", "Monday");
  assert.equal(w.lastWeekStart("2027-01-03"), "2026-12-21", "Sunday");
  assert.equal(w.lastWeekStart("2027-01-04"), "2026-12-28", "the Monday after a year end");
});

test("a week screen opens only for a real Monday", () => {
  assert.equal(w.isWeekStart("2026-12-21"), true);
  assert.equal(w.isWeekStart("2026-12-22"), false, "Tuesday");
  assert.equal(w.isWeekStart("2026-02-30"), false, "rolls over to Monday 2 Mar, but isn't a day");
  assert.equal(w.isWeekStart("2026-13-01"), false);
  assert.equal(w.isWeekStart("abc"), false);
  assert.equal(w.isWeekStart(["2026-12-21"]), false, "two start params");
  assert.equal(w.isWeekStart(undefined), false);
});

test("Today asks for last week unless it's hidden or over before the account was made", () => {
  assert.equal(w.weekToAsk({ today: "2026-12-30", hiddenWeek: null, sinceDay: "2026-11-23" }), "2026-12-21");
  assert.equal(w.weekToAsk({ today: "2026-12-30", hiddenWeek: "2026-12-21", sinceDay: "2026-11-23" }), null, "hidden with ×");
  assert.equal(w.weekToAsk({ today: "2027-01-04", hiddenWeek: "2026-12-21", sinceDay: "2026-11-23" }), "2026-12-28", "the next Monday replaces it");
  assert.equal(w.weekToAsk({ today: "2026-12-30", hiddenWeek: null, sinceDay: "2026-12-28" }), null, "made this week");
  assert.equal(w.weekToAsk({ today: "2026-12-30", hiddenWeek: null, sinceDay: "2026-12-27" }), "2026-12-21", "made on last week's Sunday");
});

test("the card shows for a week with something logged, not hidden, not before the account", () => {
  const since = "2026-11-23";
  assert.equal(w.showsWeekCard({ reply: review(), hiddenWeek: null, sinceDay: since }), true);
  assert.equal(w.showsWeekCard({ reply: undefined, hiddenWeek: null, sinceDay: since }), false, "no reply, no saved copy: no card");
  assert.equal(w.showsWeekCard({ reply: review({ state: "empty" }), hiddenWeek: null, sinceDay: since }), false);
  assert.equal(w.showsWeekCard({ reply: review(), hiddenWeek: "2026-12-21", sinceDay: since }), false);
  assert.equal(w.showsWeekCard({ reply: review(), hiddenWeek: "2026-12-14", sinceDay: since }), true, "an older hidden week doesn't hide this one");
  assert.equal(w.showsWeekCard({ reply: review(), hiddenWeek: null, sinceDay: "2026-12-28" }), false);
});

test("the card reads as the approved mockup", () => {
  const r = review();
  assert.equal(w.weekTitle(r.week.start, "2026-12-28", r.state), "Last week");
  assert.equal(w.cardRange(r), "21 to 27 Dec");
  assert.equal(w.foodFigure(r, false), "1,943 kcal a day");
  assert.equal(w.foodLine(r, false), "6 days logged · 57 under your target");
  assert.equal(w.workoutFigure(r, false), "3 of 4");
  assert.equal(w.workoutCardLine(r, false), "135 min");
  assert.equal(w.weightFigure(r, false), "−0.4 kg");
  assert.equal(w.weightCardLine(r, false), "71.2 kg, since Sun 20 Dec");
});

test("the week screen reads as the approved mockup", () => {
  const r = review();
  assert.equal(w.screenRange(r), "Mon 21 to Sun 27 Dec");
  assert.equal(w.averageLine(r), "Average of the 6 days you logged · estimate");
  assert.equal(w.dailyTargetLine(r, false), "Daily target 2,000 · 57 under");
  assert.equal(w.daysNotLogged(r), "Nothing logged on Thu, so it isn't in the average.");
  assert.equal(w.workoutDetail(r, false), "135 min · about 980 kcal burned · estimate");
  assert.equal(w.workoutItemLine(r.workouts.items[0], false), "Mon 21 · 45 min · hard");
  assert.deepEqual(w.goalDots(r, false), [true, true, true, false]);
  assert.equal(w.weightDetail(r, false), "71.2 kg on Sun 27 Dec, from 71.6 kg on Sun 20 Dec");
  assert.equal(w.weighInsLine(1), "1 weigh-in this week");
  assert.equal(w.weekTitle("2026-12-14", "2026-12-28"), "14 to 20 Dec");
  assert.equal(w.rangeText("2026-12-28", "2027-01-03"), "28 Dec to 3 Jan");
  assert.equal(w.longRange("2026-12-28", "2027-01-03"), "Mon 28 Dec to Sun 3 Jan");
});

test("a first week counts from the day the account was made", () => {
  const r = firstWeek();
  assert.equal(w.weekTitle(r.week.start, "2026-12-28", r.state), "Your first week");
  assert.equal(w.cardRange(r), "Wed 23 to Sun 27 Dec");
  assert.equal(w.screenRange(r), "Wed 23 to Sun 27 Dec · from the day you joined");
  assert.equal(w.foodLine(r, false), "4 days logged · 195 under your target");
  assert.equal(w.averageLine(r), "Average of the 4 days you logged, out of 5 · estimate");
  assert.equal(w.daysNotLogged(r), "Nothing logged on Fri. Mon and Tue were before you joined.");
  assert.equal(w.workoutCardLine(r, false), "from Wed, when you joined");
  assert.equal(w.weightFigure(r, false), "74.0 kg");
  assert.equal(w.weightCardLine(r, false), "your first weigh-in");
  const bars = w.weekBars(r, false).bars;
  assert.deepEqual(bars.map((b) => b.kind), ["before", "before", "logged", "logged", "none", "logged", "logged"]);
  assert.deepEqual(bars.map((b) => b.letter).join(""), "MTWTFSS");
});

test("no goals, no weigh-in, an old weigh-in and goal above the count read as plain facts", () => {
  const none = review({ goals: { kcalTarget: null, workoutsPerWeek: null } });
  assert.equal(w.foodLine(none, false), "6 days logged · no daily target set");
  assert.equal(w.dailyTargetLine(none, false), "No daily target set");
  assert.equal(w.workoutFigure(none, false), "3 workouts");
  assert.equal(w.workoutCardLine(none, false), "135 min · no weekly goal set");
  assert.equal(w.goalDots(none, false), null);
  assert.equal(w.weekBars(none, false).targetShare, null);

  const noWeigh = review({ weight: { weighIns: 0, lastG: null, lastDay: null, previousG: 71_600, previousDay: "2026-12-20", changeG: null, firstEver: false } });
  assert.deepEqual([w.weightFigure(noWeigh, false), w.weightCardLine(noWeigh, false), w.weightDetail(noWeigh, false)], ["No weigh-in this week", null, null]);

  const old = review({ weight: { weighIns: 1, lastG: 71_200, lastDay: "2026-12-27", previousG: null, previousDay: null, changeG: null, firstEver: false } });
  assert.equal(w.weightCardLine(old, false), "no weigh-in in the 4 weeks before");

  const over = review({ workouts: { ...review().workouts, count: 5 } });
  assert.equal(w.workoutFigure(over, false), "5 of 4");
  assert.deepEqual(w.goalDots(over, false), [true, true, true, true]);

  const unlogged = review({ food: { loggedDays: 0, countedDays: 7, avgKcal: null, days: review().food.days.map((d) => ({ ...d, kcal: null })) } });
  assert.deepEqual([w.foodFigure(unlogged, false), w.foodLine(unlogged, false), w.averageLine(unlogged), w.daysNotLogged(unlogged)], ["No meals logged", null, null, null]);
});

test("the average against the target is on it within 25 kcal either way", () => {
  assert.equal(healthText(-25, "kcalVsTarget", false), "On your target");
  assert.equal(healthText(25, "kcalVsTarget", false), "On your target");
  assert.equal(healthText(-26, "kcalVsTarget", false), "26 under your target");
  assert.equal(healthText(120, "kcalVsTarget", false), "120 over your target");
  assert.equal(healthText(1200, "kcalGap", false), "1,200 over");
  assert.equal(healthText(10, "kcalGap", false), "on target");
  assert.equal(healthText(-57, "kcalVsTarget", true), "target •••");
});

test("a workout's line says how many exercises it has, and nothing when it has none (SNW-120 16.2)", () => {
  const item = review().workouts.items[0];
  assert.equal(w.workoutItemLine({ ...item, exercises: 6 }, false), "Mon 21 · 45 min · hard · 6 exercises");
  assert.equal(w.workoutItemLine({ ...item, exercises: 1 }, false), "Mon 21 · 45 min · hard · 1 exercise");
  assert.equal(w.workoutItemLine({ ...item, exercises: 0 }, false), "Mon 21 · 45 min · hard");
  assert.equal(w.workoutItemLine({ ...item, exercises: undefined }, false), "Mon 21 · 45 min · hard", "a server before SNW-120 sends none");
  assert.equal(w.workoutItemLine({ ...item, exercises: 6 }, true), "Mon 21 · ••• min · hard · 6 exercises", "a count, kept in privacy mode");
});

test("privacy mode masks every figure: digits stay only in dates and counts of days", () => {
  for (const r of [review(), firstWeek(), review({ goals: { kcalTarget: null, workoutsPerWeek: null } })]) {
    const texts = [
      w.foodFigure(r, true), w.foodLine(r, true), w.dailyTargetLine(r, true), w.averageLine(r), w.daysNotLogged(r),
      w.workoutFigure(r, true), w.workoutCardLine(r, true), w.workoutDetail(r, true), ...r.workouts.items.map((x) => w.workoutItemLine(x, true)),
      w.weightFigure(r, true), w.weightCardLine(r, true), w.weightDetail(r, true), w.barsLabel(r, true),
    ].filter((t): t is string => !!t);
    const dates = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2}( (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))?\b/g;
    const counts = /\b\d+ (days?|weigh-ins?)\b|out of \d+|the \d+ days?|4 weeks/g;
    for (const t of texts) assert.doesNotMatch(t.replace(dates, "").replace(counts, ""), /\d/, t);
  }
  const r = review();
  assert.equal(w.foodFigure(r, true), "••• kcal a day");
  assert.equal(w.foodLine(r, true), "6 days logged · target •••");
  assert.equal(w.workoutFigure(r, true), "• of •");
  assert.equal(w.workoutCardLine(r, true), "••• min");
  assert.equal(w.weightFigure(r, true), "•• kg");
  assert.equal(w.weightCardLine(r, true), "since Sun 20 Dec");
  assert.deepEqual(w.goalDots(r, true), [false, false, false, false]);
  const masked = w.weekBars(r, true);
  assert.equal(new Set(masked.bars.filter((b) => b.kind === "logged").map((b) => b.share)).size, 1, "bars flat at one height");
});

test("VoiceOver reads the card in one summary, with Hidden for each masked figure", () => {
  const r = review();
  assert.equal(
    w.summaryLabel(r, "2026-12-28", false),
    "Last week, 21 to 27 Dec. Food, 1,943 kilocalories a day, 6 days logged, 57 under your target, estimate. Workouts, 3 of 4, 135 minutes. Weight, minus 0.4 kilograms, 71.2 kilograms, since Sun 20 Dec.",
  );
  const hidden = w.summaryLabel(r, "2026-12-28", true);
  assert.equal(hidden, "Last week, 21 to 27 Dec. Food, Hidden, 6 days logged, target Hidden, estimate. Workouts, Hidden, Hidden. Weight, Hidden, since Sun 20 Dec.");
  assert.doesNotMatch(hidden, /•/);
});

test("entries from the week still on the phone are counted, by the day they land on", () => {
  const items = [
    { kind: "meal", body: { clientId: "a", eatenAt: "2026-12-27T18:20:00Z", slot: "dinner", parser: "rules", items: [] }, id: "meal:a", idempotencyKey: "k", createdAt: 0, status: "queued" },
    { kind: "meal", body: { clientId: "b", eatenAt: "2026-12-27T18:40:00Z", slot: "dinner", parser: "rules", items: [] }, id: "meal:b", idempotencyKey: "k", createdAt: 0, status: "queued" },
    { kind: "weight", day: "2026-12-22", body: { weightG: 71_000 }, id: "weight:2026-12-22", idempotencyKey: "k", createdAt: 0, status: "queued" },
  ] as unknown as Parameters<typeof w.waitingInWeek>[0];
  assert.equal(w.waitingInWeek(items, review(), "Asia/Kolkata"), 2, "Sunday 23:50 counts, Monday 00:10 is next week");
  const failed = [
    ...items,
    { kind: "water", day: "2026-12-23", body: { glasses: 1 }, id: "water:2026-12-23", idempotencyKey: "k", createdAt: 0, status: "failed" },
  ] as unknown as Parameters<typeof w.waitingInWeek>[0];
  assert.equal(w.waitingInWeek(failed, review(), "Asia/Kolkata"), 2, "a failed entry shows in the didn't-sync row, not as waiting");
  assert.equal(w.waitingLine(1), "1 entry from this week is waiting to sync, so it isn't counted yet");
  assert.equal(w.waitingLine(2), "2 entries from this week are waiting to sync, so they aren't counted yet");
});

test("All weeks lists back to the account's first week, at most 52", () => {
  assert.deepEqual(w.pastWeeks("2026-12-30", "2026-12-02"), ["2026-12-21", "2026-12-14", "2026-12-07", "2026-11-30"]);
  assert.deepEqual(w.pastWeeks("2026-12-30", "2026-12-28"), [], "made this week");
  assert.equal(w.pastWeeks("2026-12-30", "2020-01-01").length, 52);
  assert.equal(w.pastWeekLabel("2026-12-21", "2026-12-30"), "Last week · 21 to 27 Dec");
  assert.equal(w.pastWeekLabel("2026-12-14", "2026-12-30"), "14 to 20 Dec");
});

test("Today stacks the didn't-sync row, then at most two notes in their order", () => {
  assert.deepEqual(noteStack({ failed: false, weekly: true, getStarted: true, highlights: true }), ["weekly", "getStarted"]);
  assert.deepEqual(noteStack({ failed: true, weekly: true, getStarted: true, highlights: true }), ["failed", "weekly", "getStarted"]);
  assert.deepEqual(noteStack({ failed: false, weekly: false, getStarted: true, highlights: true }), ["getStarted", "highlights"]);
  assert.deepEqual(noteStack({ failed: false, weekly: true, getStarted: false, highlights: false }), ["weekly"]);
  assert.deepEqual(noteStack({ failed: false, weekly: false, getStarted: false, highlights: false }), []);
});

test("× hides one week for one account, and keeps Get started's Hide", async () => {
  await useSeen.getState().hydrate("acct-1");
  useSeen.getState().hideGetStarted();
  useSeen.getState().hideWeekCard("2026-12-21");
  await settle();
  assert.deepEqual(JSON.parse(keychain.get(seenKey("acct-1"))!), { getStartedHidden: true, weekCardHidden: "2026-12-21", dismissed: {} });

  await useSeen.getState().hydrate("acct-2");
  assert.deepEqual([useSeen.getState().weekCardHidden, useSeen.getState().getStartedHidden], [null, false], "another account still sees it");
  useSeen.getState().hideWeekCard("2026-12-21");
  await settle();
  assert.deepEqual(JSON.parse(keychain.get(seenKey("acct-2"))!), { getStartedHidden: false, weekCardHidden: "2026-12-21", dismissed: {} });

  await useSeen.getState().hydrate("acct-1");
  assert.deepEqual([useSeen.getState().weekCardHidden, useSeen.getState().getStartedHidden], ["2026-12-21", true], "after a relaunch");
  useSeen.getState().hideWeekCard("2026-12-28");
  await settle();
  assert.deepEqual(JSON.parse(keychain.get(seenKey("acct-1"))!), { getStartedHidden: true, weekCardHidden: "2026-12-28", dismissed: {} }, "a newer week replaces the old value");
});

test("a saved copy is keyed by the week's Monday, so Monday's offline read never shows the week before", async () => {
  const sunday = w.weekPath(w.lastWeekStart("2026-12-27"));
  const monday = w.weekPath(w.lastWeekStart("2026-12-28"));
  assert.equal(sunday, "/review/week?start=2026-12-14");
  assert.equal(monday, "/review/week?start=2026-12-21");
  await cache.write(sunday, review({ week: { start: "2026-12-14", end: "2026-12-20" } }), "acct-1");
  assert.equal(await cache.read(monday, "acct-1"), null, "the week before isn't served under last week's path");
  assert.equal((await cache.read<WeekReview>(sunday, "acct-1"))?.data.week.start, "2026-12-14");
  assert.equal(await cache.read(sunday, "acct-2"), null, "nor to another account");
});

test("the review's words state facts: no praise, blame or advice", () => {
  const BANNED = /\b(great|well done|good week|bad week|only|too much|too little|on track|slipped|lost|gained|try(?! again)|aim for|should|congrat|amazing|awesome|proud|keep it up)\b/i;
  const sources = ["lib/weekReview.ts", "components/today/WeekCard.tsx", "components/review/WeekBars.tsx", "app/(app)/week-review.tsx", "app/(app)/week-reviews.tsx"];
  for (const file of sources) {
    const code = readFileSync(join(ROOT_DIR, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*.*?\*\/\}/g, "");
    // String literals and JSX text: what a person reads.
    const copy = [...(code.match(/(['"`])(?:(?!\1).)*\1/g) ?? []), ...(code.match(/>[^<>{}]+</g) ?? [])];
    for (const s of copy) assert.doesNotMatch(s, BANNED, `${file}: ${s}`);
    for (const s of copy) assert.doesNotMatch(s.replace(/!==?|!!|!\w/g, ""), /!/, `${file}: ${s}`);
  }
});
