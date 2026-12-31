import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";
import type { ExerciseSession, ExerciseStat, Page, Workout } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });
const x = require("./exercises") as typeof import("./exercises");

const stat = (over: Partial<ExerciseStat>): ExerciseStat => ({
  key: "bench_press", name: "Bench press", measure: "weight", bodyweight: false, sessions: 14, firstDay: "2026-10-05", lastDay: "2026-12-28",
  lastSets: [{ reps: 8, weightG: 50000 }], best: { reps: 8, weightG: 50000 }, bestDay: "2026-12-21", ...over,
});
const session = (day: string, sets: ExerciseSession["sets"], best: ExerciseSession["best"], volume: number): ExerciseSession =>
  ({ workoutId: `w-${day}`, day, at: `${day}T13:00:00.000Z`, sets, best, volume });

test("Exercises is a segment only once an exercise is logged, and a remembered Exercises with none reads as Days", () => {
  assert.deepEqual(x.progressViews(false).map((v) => v.key), ["days", "weight", "nutrients"]);
  assert.deepEqual(x.progressViews(true).map((v) => v.label), ["Days", "Weight", "Nutrients", "Exercises"]);
  assert.equal(x.hasExercisesView([], "exercises"), false, "no exercise: hidden, even if it was the view left open");
  assert.equal(x.hasExercisesView([stat({})], "days"), true);
  assert.equal(x.hasExercisesView(undefined, "exercises"), true, "stats on their way: kept, no flash of Days");
  assert.equal(x.hasExercisesView(undefined, "weight"), false);
  assert.equal(x.shownView("exercises", false), "days");
  assert.equal(x.shownView("exercises", true), "exercises");
  assert.equal(x.shownView("weight", false), "weight");
});

test("four views are segments on an SE at the default size, and chips from the next size up", () => {
  assert.equal(x.viewsAsChips(1, 375, 4), false, "Days · Weight · Nutrients · Exercises fit 375 pt");
  assert.equal(x.viewsAsChips(1, 393, 4), false);
  assert.equal(x.viewsAsChips(1.12, 375, 4), true);
  assert.equal(x.viewsAsChips(3.12, 430, 4), true, "AX5");
  assert.equal(x.viewsAsChips(1, 375, 3), false);
  assert.equal(x.viewsAsChips(1.35, 375, 3), false, "three still fit at xxxLarge");
  assert.equal(x.viewsAsChips(2, 375, 3), true);
});

test("the list is newest first, says yours for your own, and masks bests but not names or counts", () => {
  const stats = [
    stat({ key: "plank", name: "Plank", measure: "time", bodyweight: true, lastDay: "2026-12-24", sessions: 18, best: { seconds: 130 } }),
    stat({ key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, lastDay: "2026-12-28", sessions: 22, best: { reps: 32 } }),
    stat({ key: "m:archerpu01", name: "Archer push-up", measure: "reps", bodyweight: true, lastDay: "2026-12-19", sessions: 1, best: { reps: 8 } }),
    stat({}),
  ];
  assert.deepEqual(x.exerciseList(stats).map((s) => s.key), ["push_up", "bench_press", "plank", "m:archerpu01"], "a tie on the day keeps the server's order");
  assert.deepEqual(x.exerciseList(stats, "push").map((s) => s.name), ["Push-ups", "Archer push-up"]);
  assert.deepEqual(x.exerciseList(stats, "pushup").map((s) => s.name), ["Push-ups", "Archer push-up"], "spaces and hyphens don't matter");
  assert.equal(x.listSub(stats[0], "2026-12-31"), "Thu 24 Dec · 18 sessions");
  assert.equal(x.listSub(stats[2], "2026-12-31"), "Sat 19 Dec · 1 session · yours");
  assert.equal(x.bestSetText("weight", { reps: 8, weightG: 50000 }, false), "50 kg × 8");
  assert.equal(x.bestSetText("weight", { reps: 10, weightG: 47500 }, false), "47.5 kg × 10");
  assert.equal(x.bestSetText("reps", { reps: 32 }, false), "32 reps");
  assert.equal(x.bestSetText("time", { seconds: 130 }, false), "2:10");
  assert.equal(x.bestSetText("weight", { reps: 8, weightG: 50000 }, true), "•• kg × ••");
  assert.equal(x.bestSetText("reps", { reps: 32 }, true), "•• reps");
  assert.equal(x.bestSetText("time", { seconds: 130 }, true), "••");
  assert.equal(x.bestSetText("reps", null, false), "—", "every set carried added weight");
  assert.equal(x.listRowSpoken(stats[3], false, "2026-12-31"), "Bench press, Mon 28 Dec · 14 sessions, best 50 kilograms for 8 reps");
  assert.equal(x.listRowSpoken(stats[3], true, "2026-12-31"), "Bench press, Mon 28 Dec · 14 sessions, best Hidden");
  assert.equal(x.listRowSpoken(stats[0], false, "2026-12-31"), "Plank, Thu 24 Dec · 18 sessions, best 2 minutes 10 seconds");
});

test("ranges: 3M and 1Y back from today, All from the first session but at most the server's 5 years", () => {
  assert.deepEqual(x.historyRange("3m", "2026-12-31", "2026-10-05"), { from: "2026-10-01", to: "2026-12-31" });
  assert.deepEqual(x.historyRange("1y", "2026-12-31", null), { from: "2026-01-01", to: "2026-12-31" });
  assert.deepEqual(x.historyRange("all", "2026-12-31", "2026-10-05"), { from: "2026-10-05", to: "2026-12-31" });
  const all = x.historyRange("all", "2026-12-31", "2019-01-01");
  assert.equal((Date.parse(all.to) - Date.parse(all.from)) / 86_400_000, 1829, "under snw-api's 1,830-day cap");
  assert.equal(x.historyPath("m:archerpu01", { from: "2026-10-01", to: "2026-12-31" }), "/exercises/m%3Aarcherpu01/history?from=2026-10-01&to=2026-12-31");
  assert.equal(x.sessionsSub("3m", "2026-10-01", "2026-12-31"), "in 3 months");
  assert.equal(x.sessionsSub("1y", "2026-01-01", "2026-12-31"), "in a year");
  assert.equal(x.sessionsSub("all", "2026-10-05", "2026-12-31"), "since 5 Oct");
  assert.equal(x.sessionsSub("all", "2025-03-02", "2026-12-31"), "since 2 Mar 2025");
});

test("a history cut at the newest 2,000 counts its sessions from the oldest one shown (SNW-159)", () => {
  assert.equal(x.sessionsSub("all", "2024-03-31", "2026-12-30", "2024-04-05"), "since 5 Apr 2024", "not the range's 31 Mar");
  assert.equal(x.sessionsSub("1y", "2026-01-01", "2026-12-30", "2026-06-10"), "since 10 Jun", "a cut 1Y too");
  assert.equal(x.sessionsSub("all", "2024-03-31", "2026-12-30", null), "since 31 Mar 2024", "not cut: the range's start");
  assert.equal(x.sessionsSub("3m", "2026-10-01", "2026-12-30", null), "in 3 months");
});

test("the Best set tile says No sessions yet when nothing was ever logged (SNW-160)", () => {
  const today = "2026-12-30";
  assert.equal(x.bestSub(null, 0, today), "No sessions yet");
  assert.equal(x.bestTileSpoken("weight", null, null, 0, false, today), "Best set, no sessions yet");
  assert.equal(x.bestTileSpoken("reps", null, null, 0, true, today), "Best set, no sessions yet", "nothing to hide");
  assert.equal(x.bestSub(null, 4, today), "none without added weight", "sessions, every set with added weight");
  assert.equal(x.bestTileSpoken("reps", null, null, 4, false, today), "Best set, no best set without added weight");
  assert.equal(x.bestSub("2026-12-21", 14, today), "Mon 21 Dec");
  assert.equal(x.bestSub("2025-11-02", 14, today), "Sun 2 Nov 2025");
  assert.equal(x.bestTileSpoken("weight", { reps: 8, weightG: 50000 }, "2026-12-21", 14, false, today), "Best set, 50 kilograms for 8 reps, Mon 21 Dec");
  assert.equal(x.bestTileSpoken("weight", { reps: 8, weightG: 50000 }, "2026-12-21", 14, true, today), "Best set, Hidden, Mon 21 Dec");
});

const benchSessions = [
  session("2026-12-28", [{ reps: 12, weightG: 40000 }, { reps: 10, weightG: 45000 }, { reps: 8, weightG: 50000 }], { reps: 8, weightG: 50000 }, 1_330_000),
  session("2026-12-24", [{ reps: 12, weightG: 40000 }, { reps: 10, weightG: 47500 }], { reps: 10, weightG: 47500 }, 955_000),
  session("2026-12-21", [{ reps: 12, weightG: 40000 }, { reps: 9, weightG: 50000 }], { reps: 9, weightG: 50000 }, 930_000),
];

test("one point per session, oldest first: the best set's weight, reps or time, or the volume", () => {
  assert.deepEqual(x.chartPoints(benchSessions, "weight", "best").map((p) => [p.day, p.value]), [["2026-12-21", 50000], ["2026-12-24", 47500], ["2026-12-28", 50000]]);
  assert.deepEqual(x.chartPoints(benchSessions, "weight", "volume").map((p) => p.value), [930_000, 955_000, 1_330_000], "volume bars in rep·grams");
  const push = [session("2026-12-28", [{ reps: 20 }, { reps: 12, weightG: 10000 }], { reps: 20 }, 20), session("2026-12-24", [{ reps: 12, weightG: 10000 }], null, 0)];
  assert.deepEqual(x.chartPoints(push, "reps", "best").map((p) => [p.day, p.value]), [["2026-12-28", 20]], "a session with only added-weight sets has no best set to draw");
  assert.deepEqual(x.chartPoints(push, "reps", "volume").map((p) => p.value), [0, 20], "but it is a bar: no volume counted");
  const plank = [session("2026-12-28", [{ seconds: 65 }, { seconds: 45 }], { seconds: 65 }, 110)];
  assert.deepEqual(x.chartPoints(plank, "time", "best").map((p) => p.value), [65]);
  assert.deepEqual(x.chartPoints(plank, "time", "volume").map((p) => p.value), [110]);
  const [first] = x.chartPoints(benchSessions, "weight", "best");
  assert.equal(x.pointText("weight", "best", first, false), "50 kg × 9");
  assert.equal(x.pointText("weight", "volume", x.chartPoints(benchSessions, "weight", "volume")[2], false), "1,330 kg");
  assert.equal(x.volumeText("reps", 180, { reps: 20 }, false), "180 reps");
  assert.equal(x.volumeText("time", 400, { seconds: 65 }, false), "6:40");
});

test("SNW-173: no set counted toward volume (every set had added weight) reads — like the best set", () => {
  const push = [session("2026-12-28", [{ reps: 20 }], { reps: 20 }, 20), session("2026-12-24", [{ reps: 12, weightG: 10000 }, { reps: 10, weightG: 10000 }], null, 0)];
  assert.equal(x.volumeText("reps", 0, null, false), "—");
  assert.equal(x.volumeText("time", 0, null, true), "—");
  assert.equal(x.pointText("reps", "volume", x.chartPoints(push, "reps", "volume")[0], false), "—", "the tooltip on that session's bar");
  assert.equal(x.sessionVolumeText("reps", 0, null, false), "—", "the session row on the exercise page");
  assert.equal(x.sessionSpoken("reps", push[1], false, "2026-12-31"), "Thu 24 Dec, 2 sets, best no best set without added weight, no volume without added weight");
  const weighted = { name: "Pull-ups", measure: "reps" as const, sessions: [push[1]], best: null, bestDay: null };
  assert.equal(x.exerciseSummary(weighted, "3m", "volume", "2026-12-31", false), "Pull-ups, last 3 months, 1 session, no volume without added weight.");
});

test("the axis takes whole steps, bars start at 0, and privacy mode masks the labels but keeps the shape", () => {
  const best = x.chartPoints(benchSessions, "weight", "best");
  const open = x.chartModel(best, "weight", "best", false);
  const hidden = x.chartModel(best, "weight", "best", true);
  assert.deepEqual(open.scale, { lo: 47000, hi: 50000, ticks: [47000, 48000, 49000, 50000] }, "whole kilos around 47.5 to 50 kg");
  assert.ok(open.scale.lo <= 47500 && open.scale.hi >= 50000 && open.scale.ticks.length <= 5, JSON.stringify(open.scale));
  assert.deepEqual(open.ticks.map((t) => t.label), open.scale.ticks.map((t) => `${t / 1000} kg`));
  assert.deepEqual(hidden.scale, open.scale, "the same scale");
  assert.deepEqual(hidden.values, open.values, "the same points, so the same shape");
  assert.ok(hidden.ticks.every((t) => t.label === "•• kg"), "labels masked");
  const volume = x.chartModel(x.chartPoints(benchSessions, "weight", "volume"), "weight", "volume", false);
  assert.equal(volume.scale.lo, 0, "bars stand on 0");
  assert.ok(volume.scale.hi >= 1_330_000);
  assert.ok(volume.ticks.every((t) => /^[\d,]+ kg$/.test(t.label)), JSON.stringify(volume.ticks));
  const reps = x.exerciseScale([12, 18, 32], "reps", "best");
  assert.ok(reps.ticks.every((t) => Number.isInteger(t)) && reps.lo <= 12 && reps.hi >= 32);
  const time = x.chartModel([{ day: "2026-12-28", workoutId: "w", value: 130, set: { seconds: 130 } }, { day: "2026-12-29", workoutId: "w2", value: 60, set: { seconds: 60 } }], "time", "best", false);
  assert.ok(time.ticks.every((t) => /^\d+:\d\d$/.test(t.label)), JSON.stringify(time.ticks));
  const one = x.exerciseScale([50000], "weight", "best");
  assert.ok(one.hi > one.lo, "a single session still has room");
});

test("VoiceOver reads one sentence for the chart, and hides the amounts in privacy mode", () => {
  const h = { name: "Bench press", measure: "weight" as const, sessions: benchSessions, best: { reps: 8, weightG: 50000 }, bestDay: "2026-12-21" };
  assert.equal(x.exerciseSummary(h, "3m", "best", "2026-12-31", false), "Bench press, last 3 months, 3 sessions, best set 50 kilograms for 8 reps on 21 December.");
  assert.equal(x.exerciseSummary(h, "all", "volume", "2026-12-31", false), "Bench press, all time, 3 sessions, most volume 1,330 kilograms on 28 December.");
  assert.equal(x.exerciseSummary(h, "1y", "best", "2026-12-31", true), "Bench press, last year, 3 sessions, amounts hidden.");
  assert.equal(x.exerciseSummary({ ...h, bestDay: "2025-11-02" }, "all", "best", "2026-12-31", false), "Bench press, all time, 3 sessions, best set 50 kilograms for 8 reps on 2 November 2025.");
  assert.equal(x.exerciseSummary({ ...h, sessions: [] }, "3m", "best", "2026-12-31", false), "Bench press, last 3 months, no sessions.");
  const plank = { name: "Plank", measure: "time" as const, sessions: [session("2026-12-28", [{ seconds: 65 }], { seconds: 65 }, 65)], best: { seconds: 3725 }, bestDay: "2026-12-28" };
  assert.equal(x.exerciseSummary(plank, "3m", "best", "2026-12-31", false), "Plank, last 3 months, 1 session, best set 1 hour 2 minutes 5 seconds on 28 December.");
  const push = { name: "Push-ups", measure: "reps" as const, sessions: [session("2026-12-28", [{ reps: 1 }], { reps: 1 }, 1)], best: { reps: 1 }, bestDay: "2026-12-28" };
  assert.equal(x.exerciseSummary(push, "3m", "volume", "2026-12-31", false), "Push-ups, last 3 months, 1 session, most volume 1 rep on 28 December.");
});

test("a session's line marks its best set, and masks figures but keeps the set count", () => {
  assert.deepEqual(x.sessionParts("weight", benchSessions[0], false), [{ text: "40 × 12", best: false }, { text: "45 × 10", best: false }, { text: "50 × 8", best: true }]);
  const twice = session("2026-12-20", [{ reps: 15 }, { reps: 15 }], { reps: 15 }, 30);
  assert.deepEqual(x.sessionParts("reps", twice, false).map((p) => p.best), [true, false], "only the first of equal sets");
  assert.deepEqual(x.sessionParts("reps", session("d", [{ reps: 12, weightG: 10000 }], null, 0), false), [{ text: "12 (+10 kg)", best: false }], "one set, not two (SNW-158)");
  assert.deepEqual(x.sessionParts("weight", benchSessions[0], true).map((p) => p.text), ["•• × ••", "•• × ••", "•• × ••"]);
  const bench = { reps: 8, weightG: 50000 };
  assert.equal(x.sessionVolumeText("weight", 2_340_000, bench, false), "2,340 kg volume");
  assert.equal(x.sessionVolumeText("reps", 48, { reps: 15 }, false), "48 reps in all");
  assert.equal(x.sessionVolumeText("time", 400, { seconds: 65 }, false), "6:40 in all");
  assert.equal(x.sessionVolumeText("weight", 2_340_000, bench, true), "•• kg volume");
  assert.equal(x.sessionSpoken("weight", benchSessions[0], false, "2026-12-31"), "Mon 28 Dec, 3 sets, best 50 kilograms for 8 reps, 1,330 kilograms volume");
  assert.equal(x.sessionSpoken("weight", benchSessions[0], true, "2026-12-31"), "Mon 28 Dec, 3 sets, amounts hidden");
});

test("a day outside today's year carries its year on the axis, the tooltip, the rows and the list (SNW-157)", () => {
  const today = "2026-12-30";
  const points = [{ day: "2024-04-05" }, { day: "2025-01-01" }, { day: "2026-12-30" }];
  assert.deepEqual(x.axisDays(points, today), ["5 Apr 2024", "18 Aug 2025", "30 Dec"], "the middle day of an All range is in 2025, not the first label's 2024");
  assert.deepEqual(x.axisDays([{ day: "2026-10-05" }, { day: "2026-11-01" }, { day: "2026-12-28" }], today), ["5 Oct", "16 Nov", "28 Dec"], "this year's days stay short");
  assert.deepEqual(x.axisDays([{ day: "2025-11-03" }, { day: "2025-12-20" }], today), ["3 Nov 2025", "20 Dec 2025"], "two points: first and last");
  assert.deepEqual(x.axisDays([{ day: "2026-12-28" }], today), ["28 Dec"]);
  assert.deepEqual(x.axisDays([], today), []);
  assert.equal(x.dayWithYear("2024-04-05", today), "Fri 5 Apr 2024", "the tooltip title and a session row");
  assert.equal(x.dayWithYear("2025-04-05", today), "Sat 5 Apr 2025", "so 2024's and 2025's 5 Apr can't look the same");
  assert.equal(x.dayWithYear("2026-12-28", today), "Mon 28 Dec");
  const old = session("2025-04-05", [{ reps: 8, weightG: 50000 }], { reps: 8, weightG: 50000 }, 400_000);
  assert.equal(x.sessionSpoken("weight", old, false, today), "Sat 5 Apr 2025, 1 set, best 50 kilograms for 8 reps, 400 kilograms volume");
  assert.equal(x.sessionSpoken("weight", old, true, today), "Sat 5 Apr 2025, 1 set, amounts hidden");
  assert.equal(x.listSub(stat({ lastDay: "2025-11-02", sessions: 3 }), today), "Sun 2 Nov 2025 · 3 sessions");
});

test("a session tap reads that day's workouts and opens the one with the session's id", async () => {
  const gym = { _id: "w-2026-12-28", kind: "gym", day: "2026-12-28" } as unknown as Workout;
  const walk = { _id: "w-other", kind: "walk", day: "2026-12-28" } as unknown as Workout;
  const calls: string[] = [];
  let opened: Workout | null = null;
  const deps = {
    get: async (path: string): Promise<Page<Workout>> => {
      calls.push(path);
      return { items: [walk, gym], page: 1, limit: 50, hasNextPage: false, total: 2 };
    },
    open: (w: Workout) => { opened = w; },
    push: (path: string) => { calls.push(`push ${path}`); },
  };
  assert.equal(await x.openSession(benchSessions[0], deps), null);
  assert.equal(opened, gym, "the session's workout, not the other one that day");
  assert.deepEqual(calls, ["/workouts?from=2026-12-28&to=2026-12-28", "push /workout-entry"]);
  calls.length = 0;
  opened = null;
  assert.equal(await x.openSession({ day: "2026-12-28", workoutId: "w-deleted" }, deps), x.GONE);
  assert.equal(opened, null);
  assert.deepEqual(calls, ["/workouts?from=2026-12-28&to=2026-12-28"], "nothing opened for a workout deleted since");
});
