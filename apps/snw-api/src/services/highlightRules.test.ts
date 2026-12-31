import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ExerciseMeasure, ExerciseSet, FigureKind, Highlight } from "@snack-n-sweat/types";
import { addDays } from "../utils/timezone";
import { COPY, highlightsFrom, isWarmingUp, type HighlightSnapshot } from "./highlightRules";
import { bestOf } from "./exerciseMath";
import { exerciseBests, type ExerciseSessions, type MealDay, type NutrientDayAmount } from "./highlightSnapshotMath";

const TODAY = "2026-12-03";
const span = (from: string, to: string): string[] => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
};
const meals = (from: string, to: string, kcal = 1800): MealDay[] => span(from, to).map((day) => ({ day, meals: 1, kcal }));
const POHA = "chai|1|cup;poha|1|plate";
/** One exercise's sessions, oldest first, each one set; a day's set is `[day, set]`. */
const ex = (key: string, name: string, measure: ExerciseMeasure, done: [string, ExerciseSet | ExerciseSet[]][]): ExerciseSessions => ({
    key, name, measure, sessions: done.map(([day, sets]) => ({ day, at: Date.parse(`${day}T12:00:00Z`), sets: Array.isArray(sets) ? sets : [sets] })),
});
const kg = (k: number, reps = 8): ExerciseSet => ({ weightG: k * 1000, reps });
/** Bench press at 50 kg on 12, 19 and 26 Nov (the first 21 days before 3 Dec), then 52.5 today. */
const BENCH = ex("bench_press", "Bench press", "weight", [["2026-11-12", kg(50)], ["2026-11-19", kg(47.5)], ["2026-11-26", kg(50)], [TODAY, kg(52.5)]]);
const bests = (...e: ExerciseSessions[]) => exerciseBests(e, addDays(TODAY, -6), TODAY);
/** One meal a day from `from` to `to` with `g` grams of a nutrient, fully known. */
const grams = (from: string, to: string, g: number, missing = false): NutrientDayAmount[] => span(from, to).map((day) => ({ day, meals: 1, amount: g * 1000, missing }));
const poha = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `meal${i}`, signature: POHA, line: "Poha, chai", eatenAt: 1_000 + i }));

/** A made-up account on Thursday 3 Dec 2026 where every rule fires. */
const full = (): HighlightSnapshot => ({
    today: TODAY,
    since: "2026-01-01",
    goals: { kcalTarget: 2000, workoutsPerWeek: 3, waterGlasses: 8 },
    // 1 to 20 Oct, then every day from 1 Nov: a 33-day run, today included, after one of 20.
    mealDays: [...meals("2026-10-01", "2026-10-20"), ...meals("2026-11-01", TODAY)],
    workoutDays: [
        { day: "2026-10-05", count: 2 },
        { day: "2026-11-16", count: 3 }, { day: "2026-11-23", count: 3 },
        { day: "2026-12-01", count: 3 }, { day: "2026-12-02", count: 2 }, { day: "2026-12-03", count: 2 },
    ],
    waterDays: [...span("2026-11-29", "2026-12-02").map((day) => ({ day, glasses: 8 })), { day: TODAY, glasses: 3 }],
    milestones: { start: { day: "2026-10-01", weightG: 80_000 }, reached: [{ quarter: 1, day: "2026-11-10" }, { quarter: 2, day: "2026-12-01" }] },
    recentMeals: poha(4),
    usual: { count: 2, signatures: ["dal|1|bowl"] },
    exerciseBests: bests(BENCH),
    // Protein reached 29 Nov to today (5 days, today included); fibre within a limit for 3 days.
    nutrients: [
        { key: "prot", target: 60_000, kind: "reach", days: grams("2026-11-29", TODAY, 70) },
        { key: "fib", target: 30_000, kind: "limit", days: grams("2026-11-30", TODAY, 20) },
    ],
});

const fired = (s: HighlightSnapshot) => highlightsFrom(s).highlights;
const rule = (s: HighlightSnapshot, id: Highlight["ruleId"]) => fired(s).find((h) => h.ruleId === id) ?? null;
const tokens = (text: string | null) => [...(text ?? "").matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

describe("highlight rules", () => {
    it("fires every rule on a full account, ranked: rank, then the bigger bucket", () => {
        const r = highlightsFrom(full());
        assert.equal(r.warmingUp, false);
        assert.equal(r.date, TODAY);
        assert.deepEqual(r.highlights.map((h) => h.key), [
            "weight_milestone:2026-10-01:2",
            "logging_best:30",
            "workouts_month_best:2026-12",
            "exercise_best:bench_press:52500",
            "target_run:2026-11-01:30",
            "protein_run:reach:2026-11-29:5",
            "water_run:2026-11-29:3",
            "fibre_run:limit:2026-11-30:3",
            "workout_weeks:2026-11-16:2",
            r.highlights.find((h) => h.ruleId === "repeat_meal")!.key,
            "month_logged:2026-11",
        ]);
        const byRule = Object.fromEntries(r.highlights.map((h) => [h.ruleId, h]));
        assert.equal(byRule.weight_milestone.title, "Half of the way to your target weight");
        assert.deepEqual(byRule.target_run.figures, { days: { kind: "days", value: 32 } });
        assert.equal(byRule.target_run.body, "Counted against your current daily target.");
        assert.deepEqual(byRule.workouts_month_best.figures, { count: { kind: "count", value: 7 } });
        assert.deepEqual(byRule.logging_best.figures, { days: { kind: "days", value: 33 } });
        assert.equal(byRule.repeat_meal.title, "Poha, chai, {times} times in two weeks");
        assert.deepEqual(byRule.repeat_meal.action, { label: "Save as a usual meal", kind: "saveUsual", mealId: "meal3", name: "Poha, chai" });
        assert.match(byRule.repeat_meal.key, /^repeat_meal:[0-9a-f]{12}$/);
        assert.equal(byRule.month_logged.title, "You logged meals on {days} days in November");
        assert.equal(byRule.month_logged.route, "/progress?view=days&month=2026-11");
        assert.equal(byRule.water_run.route, null);
        assert.equal(byRule.exercise_best.rank, 70);
        assert.equal(byRule.exercise_best.title, "Heaviest bench press yet: {lift}");
        assert.deepEqual(byRule.exercise_best.figures, { lift: { kind: "lift", value: 52_500 } });
        assert.equal(byRule.exercise_best.route, "/progress?view=exercises&key=bench_press");
    });

    it("every token in a fired highlight has a figure, and no word token is left", () => {
        for (const h of fired(full())) {
            for (const t of [...tokens(h.title), ...tokens(h.body)]) assert.ok(t in h.figures, `${h.ruleId}: {${t}} has no figure`);
            assert.ok(!/\{(name|month)\}/.test(h.title), h.ruleId);
        }
    });

    it("stays quiet at each floor", () => {
        const s = full();
        // target_run: 2 days vs 3.
        const two = { ...s, mealDays: [...meals("2026-10-01", "2026-11-30", 2500), ...meals("2026-12-01", TODAY)] };
        assert.equal(rule(two, "target_run"), null);
        const three = { ...s, mealDays: [...meals("2026-10-01", "2026-11-29", 2500), ...meals("2026-11-30", TODAY)] };
        assert.equal(rule(three, "target_run")?.key, "target_run:2026-11-30:3");
        // workouts_month_best: 3 this month vs 4, and two earlier months needed.
        const w = (dec: number, earlier = s.workoutDays.slice(0, 3)) => ({ ...s, workoutDays: [...earlier, { day: "2026-12-01", count: dec }] });
        assert.equal(rule({ ...w(3), workoutDays: [{ day: "2026-10-05", count: 1 }, { day: "2026-11-05", count: 1 }, { day: "2026-12-01", count: 3 }] }, "workouts_month_best"), null);
        assert.equal(rule({ ...w(4), workoutDays: [{ day: "2026-10-05", count: 1 }, { day: "2026-11-05", count: 1 }, { day: "2026-12-01", count: 4 }] }, "workouts_month_best")?.figures.count.value, 4);
        assert.equal(rule({ ...w(9), workoutDays: [{ day: "2026-11-05", count: 1 }, { day: "2026-12-01", count: 9 }] }, "workouts_month_best"), null, "one earlier month isn't a record");
        assert.equal(rule(w(6), "workouts_month_best"), null, "equal to the best isn't more");
        // logging_best: 6-day run vs 7, after an earlier run of 7.
        const run = (n: number) => ({ ...s, mealDays: [...meals("2026-10-01", "2026-10-07"), ...meals(addDays(TODAY, 1 - n), TODAY)] });
        assert.equal(rule(run(7), "logging_best"), null, "7 doesn't beat 7");
        assert.equal(rule(run(8), "logging_best")?.key, "logging_best:7");
        assert.equal(rule({ ...s, mealDays: [...meals("2026-10-01", "2026-10-06"), ...meals("2026-11-20", TODAY)] }, "logging_best"), null, "no earlier run of 7");
        // repeat_meal: 3 times vs 4; never for a usual meal or with 30 of them.
        assert.equal(rule({ ...s, recentMeals: poha(3) }, "repeat_meal"), null);
        assert.equal(rule({ ...s, usual: { count: 3, signatures: [POHA] } }, "repeat_meal"), null);
        assert.equal(rule({ ...s, usual: { count: 30, signatures: [] } }, "repeat_meal"), null);
        // month_logged: only on days 1 to 5, and 10 days logged.
        assert.equal(rule({ ...s, today: "2026-12-06", mealDays: [...s.mealDays, ...meals("2026-12-04", "2026-12-06")] }, "month_logged"), null);
        assert.equal(rule({ ...s, mealDays: [...meals("2026-10-01", "2026-10-20"), ...meals("2026-11-20", "2026-11-28"), ...meals("2026-12-01", TODAY)] }, "month_logged"), null, "9 days");
        // water_run and workout_weeks: 2 days vs 3, 1 week vs 2.
        assert.equal(rule({ ...s, waterDays: s.waterDays.slice(2) }, "water_run"), null);
        assert.equal(rule({ ...s, workoutDays: s.workoutDays.filter((d) => d.day !== "2026-11-16") }, "workout_weeks"), null);
    });

    it("keys move with the bucket, so a dismissal holds until the next one", () => {
        const at = (n: number) => rule({ ...full(), mealDays: [...meals("2026-09-01", addDays(TODAY, -n - 1), 2500), ...meals(addDays(TODAY, -n), TODAY)] }, "target_run")?.key;
        assert.equal(at(4), "target_run:2026-11-29:3");
        assert.equal(at(5), "target_run:2026-11-28:5");
        assert.equal(at(6), "target_run:2026-11-27:5");
        assert.equal(at(7), "target_run:2026-11-26:7");
    });

    it("says nothing about a day that missed the person's own target", () => {
        const s = { ...full(), mealDays: meals("2026-10-01", TODAY, 2600) };
        assert.equal(rule(s, "target_run"), null);
        assert.ok(fired(s).every((h) => !/target\b/.test(h.title) || ["weight_milestone", "protein_run"].includes(h.ruleId)));
        const missed: HighlightSnapshot = { ...full(), nutrients: [
            { key: "prot", target: 60_000, kind: "reach", days: grams("2026-11-01", TODAY, 40) },
            { key: "fib", target: 30_000, kind: "limit", days: grams("2026-11-01", TODAY, 45) },
        ] };
        assert.deepEqual(fired(missed).filter((h) => h.ruleId === "protein_run" || h.ruleId === "fibre_run"), [], "under a Reach, over a Limit: nothing");
        assert.ok(templates(COPY).every((t) => !/\b(missed|short|under|over|below|above|only)\b/i.test(t)), "no template names a miss");
    });

    it("the milestone shows for 7 days from the day it was reached", () => {
        const m = (day: string) => ({ ...full(), milestones: { start: { day: "2026-10-01", weightG: 80_000 }, reached: [{ quarter: 1 as const, day }] } });
        assert.equal(rule(m("2026-11-27"), "weight_milestone")?.key, "weight_milestone:2026-10-01:1");
        assert.equal(rule(m("2026-11-26"), "weight_milestone"), null);
    });

    it("is total: no goals, no weights, no workouts, no meals", () => {
        const bare: HighlightSnapshot = {
            today: TODAY, since: "2026-01-01", goals: { kcalTarget: null, workoutsPerWeek: null, waterGlasses: null },
            mealDays: meals("2026-11-25", "2026-11-29"), workoutDays: [], waterDays: [], milestones: null, recentMeals: [], usual: { count: 0, signatures: [] }, exerciseBests: [], nutrients: [],
        };
        assert.deepEqual(highlightsFrom(bare), { date: TODAY, highlights: [], warmingUp: false });
        assert.deepEqual(rule({ ...full(), milestones: { start: null, reached: [] } }, "weight_milestone"), null);
    });

    it("warms up for the first 7 days and until 5 days have a meal", () => {
        const s = full();
        assert.equal(isWarmingUp({ ...s, since: addDays(TODAY, -6) }), true);
        assert.equal(isWarmingUp({ ...s, since: addDays(TODAY, -7) }), false);
        assert.equal(isWarmingUp({ ...s, mealDays: meals("2026-11-30", TODAY) }), true);
        assert.deepEqual(highlightsFrom({ ...s, since: addDays(TODAY, -3) }), { date: TODAY, highlights: [], warmingUp: true });
    });

    it("a typed name can't become a token", () => {
        const s = { ...full(), recentMeals: poha(4).map((m) => ({ ...m, line: "{days} soup" })) };
        assert.equal(rule(s, "repeat_meal")?.title, "days soup, {times} times in two weeks");
    });
});

describe("protein_run and fibre_run (SNW-113)", () => {
    type N = HighlightSnapshot["nutrients"][number];
    const prot = (kind: N["kind"], days: NutrientDayAmount[], target = 60_000): N => ({ key: "prot", target, kind, days });
    const fib = (kind: N["kind"], days: NutrientDayAmount[], target = 30_000): N => ({ key: "fib", target, kind, days });
    const runs = (...nutrients: N[]) => fired({ ...full(), nutrients }).filter((h) => h.ruleId === "protein_run" || h.ruleId === "fibre_run");

    it("a Reach run: words, key, rank, figure and where a tap goes", () => {
        const [h, ...rest] = runs(prot("reach", grams("2026-11-29", TODAY, 70)));
        assert.equal(rest.length, 0);
        assert.deepEqual(h, {
            ruleId: "protein_run", key: "protein_run:reach:2026-11-29:5", rank: 60, title: "Protein target reached {days} days in a row",
            body: "Counted against your current protein target.", figures: { days: { kind: "days", value: 5 } }, route: "/progress?view=nutrients&key=prot", action: null,
        });
        const [f] = runs(fib("reach", grams("2026-11-29", TODAY, 31)));
        assert.deepEqual([f.key, f.title, f.body, f.route], ["fibre_run:reach:2026-11-29:5", "Fibre target reached {days} days in a row", "Counted against your current fibre target.", "/progress?view=nutrients&key=fib"]);
    });

    it("a Limit run is worded for a limit and ends yesterday", () => {
        const [p] = runs(prot("limit", grams("2026-11-29", TODAY, 50)));
        assert.deepEqual([p.key, p.title, p.body, p.figures.days.value], ["protein_run:limit:2026-11-29:3", "Within your protein limit {days} days in a row", "Counted against your current protein limit.", 4]);
        const [f] = runs(fib("limit", grams("2026-11-29", TODAY, 20)));
        assert.deepEqual([f.title, f.body], ["Within your fibre limit {days} days in a row", "Counted against your current fibre limit."]);
    });

    it("stays quiet at 2 days and fires at 3, for both kinds", () => {
        assert.deepEqual(runs(prot("reach", grams(addDays(TODAY, -1), TODAY, 70))), []);
        assert.equal(runs(prot("reach", grams(addDays(TODAY, -2), TODAY, 70)))[0]?.key, `protein_run:reach:${addDays(TODAY, -2)}:3`);
        assert.equal(runs(prot("reach", grams(addDays(TODAY, -3), addDays(TODAY, -1), 70)))[0]?.key, `protein_run:reach:${addDays(TODAY, -3)}:3`, "today not reached yet: three finished days still count");
        assert.deepEqual(runs(prot("limit", grams(addDays(TODAY, -2), TODAY, 50))), [], "a Limit's today doesn't count: 2 days");
        assert.equal(runs(prot("limit", grams(addDays(TODAY, -3), TODAY, 50)))[0]?.key, `protein_run:limit:${addDays(TODAY, -3)}:3`);
    });

    it("the kind is in the key, so a flip mid-run gives a new note and no Reach one", () => {
        const days = grams("2026-11-29", TODAY, 50);
        assert.deepEqual(runs(prot("reach", days, 45_000)).map((h) => h.key), ["protein_run:reach:2026-11-29:5"]);
        assert.deepEqual(runs(prot("limit", days, 55_000)).map((h) => h.key), ["protein_run:limit:2026-11-29:3"], "flipped to a Limit: finished days only");
        assert.deepEqual(runs(prot("limit", days, 45_000)), [], "the same number as a Limit: every day is over it");
    });

    it("a target removed mid-run fires nothing", () => {
        assert.deepEqual(runs(), []);
        assert.deepEqual(runs(fib("reach", grams("2026-11-01", TODAY, 10))), [], "only fibre set, and never reached");
    });

    it("sends both, bigger bucket first, then protein; the phone keeps one (Sagnik's S3 ruling)", () => {
        const both = runs(prot("reach", grams("2026-11-29", TODAY, 70)), fib("reach", grams("2026-11-23", TODAY, 31)));
        assert.deepEqual(both.map((h) => h.key), ["fibre_run:reach:2026-11-23:10", "protein_run:reach:2026-11-29:5"]);
        const tie = runs(fib("reach", grams("2026-11-29", TODAY, 31)), prot("limit", grams("2026-11-28", TODAY, 50)));
        assert.deepEqual(tie.map((h) => h.key), ["protein_run:limit:2026-11-28:5", "fibre_run:reach:2026-11-29:5"], "same bucket: protein first");
    });

    it("a day not known breaks a run, and a partly known day over a Reach counts", () => {
        const gap = grams("2026-11-26", TODAY, 70).map((d) => (d.day === "2026-12-01" ? { ...d, amount: 30_000, missing: true } : d));
        assert.deepEqual(runs(prot("reach", gap)), [], "1 Dec not known: 2 Dec to today is only 2 days");
        const over = grams("2026-11-29", TODAY, 70).map((d) => (d.day === "2026-12-01" ? { ...d, missing: true } : d));
        assert.equal(runs(prot("reach", over))[0]?.figures.days.value, 5);
    });

    it("warms up as every rule does", () => {
        assert.deepEqual(highlightsFrom({ ...full(), since: addDays(TODAY, -3) }).highlights, []);
    });
});

describe("exercise_best (SNW-120 16.1)", () => {
    const best = (...e: ExerciseSessions[]) => rule({ ...full(), exerciseBests: bests(...e) }, "exercise_best");
    const sessions = (b: ExerciseSessions, drop: number) => ({ ...b, sessions: b.sessions.filter((_, i) => i !== drop) });
    /** Three earlier sessions from 1 Nov, the best 50 kg, so any day this week clears the floor. */
    const early: [string, ExerciseSet[]][] = [["2026-11-01", [kg(50)]], ["2026-11-12", [kg(47.5)]], ["2026-11-26", [kg(50)]]];

    it("fires after 3 earlier sessions over 21 days, and not below", () => {
        assert.equal(best(BENCH)?.key, "exercise_best:bench_press:52500");
        assert.equal(best(sessions(BENCH, 1)), null, "2 earlier sessions");
        const late = ex("bench_press", "Bench press", "weight", [["2026-11-13", kg(50)], ["2026-11-19", kg(47.5)], ["2026-11-26", kg(50)], [TODAY, kg(52.5)]]);
        assert.equal(best(late), null, "the first earlier one 20 days before");
        const four = ex("bench_press", "Bench press", "weight", [["2026-11-13", kg(50)], ["2026-11-19", kg(47.5)], ["2026-11-26", kg(50)], ["2026-12-01", kg(45)], [TODAY, kg(52.5)]]);
        assert.equal(best(four), null, "more sessions don't make up for fewer days");
    });

    it("needs more than every earlier session, inside the last 7 days", () => {
        const at = (last: [string, ExerciseSet]) => best(ex("bench_press", "Bench press", "weight", [...early, last]));
        assert.equal(at([TODAY, kg(50)]), null, "equal to the best");
        assert.equal(at([TODAY, kg(50, 12)]), null, "more reps at the same weight isn't heavier");
        assert.equal(at(["2026-11-27", kg(55)])?.key, "exercise_best:bench_press:55000", "6 days back");
        assert.equal(at(["2026-11-26", kg(55)]), null, "7 days back");
        const ahead = ex("bench_press", "Bench press", "weight", [...BENCH.sessions.map((s) => [s.day, s.sets] as [string, ExerciseSet[]]), ["2026-12-05", kg(60)]]);
        assert.equal(best(ahead)?.key, "exercise_best:bench_press:52500", "a session dated after today is not read");
    });

    it("the key moves with a new best, so a dismissal holds until the next record", () => {
        const again = ex("bench_press", "Bench press", "weight", [...early, ["2026-11-30", kg(52.5)], ["2026-12-02", kg(52.5)]]);
        assert.equal(best(again)?.key, "exercise_best:bench_press:52500", "the same best again is the same key");
        const next = ex("bench_press", "Bench press", "weight", [...again.sessions.map((s) => [s.day, s.sets] as [string, ExerciseSet[]]), [TODAY, kg(55)]]);
        const h = best(next)!;
        assert.equal(h.key, "exercise_best:bench_press:55000");
        assert.deepEqual(h.figures, { lift: { kind: "lift", value: 55_000 } }, "the newest record in the week");
    });

    it("at most one in a reply, the newest", () => {
        const push = ex("push_up", "Push-ups", "reps", [["2026-11-01", { reps: 20 }], ["2026-11-10", { reps: 25 }], ["2026-11-20", { reps: 22 }], ["2026-12-02", { reps: 30 }]]);
        const plank = ex("plank", "Plank", "time", [["2026-11-01", { seconds: 60 }], ["2026-11-10", { seconds: 75 }], ["2026-11-20", { seconds: 80 }], ["2026-11-29", { seconds: 90 }]]);
        assert.equal(bests(plank, push, BENCH).length, 3, "three records this week");
        const shown = fired({ ...full(), exerciseBests: bests(plank, push, BENCH) }).filter((h) => h.ruleId === "exercise_best");
        assert.deepEqual(shown.map((h) => h.key), ["exercise_best:bench_press:52500"]);
        const sameDay = fired({ ...full(), exerciseBests: bests(ex("push_up", "Push-ups", "reps", push.sessions.map((s, i) => [i === 3 ? TODAY : s.day, s.sets])), BENCH) });
        assert.equal(sameDay.filter((h) => h.ruleId === "exercise_best").length, 1, "two on the same day still make one");
    });

    it("a title per measure, every token with its figure, the name in lower case", () => {
        const push = ex("push_up", "Push-ups", "reps", [["2026-11-01", { reps: 20 }], ["2026-11-10", { reps: 25 }], ["2026-11-20", { reps: 22 }], [TODAY, { reps: 33 }]]);
        const plank = ex("plank", "Plank", "time", [["2026-11-01", { seconds: 60 }], ["2026-11-10", { seconds: 75 }], ["2026-11-20", { seconds: 80 }], [TODAY, { seconds: 174 }]]);
        const mine = ex("m:archer0001", "{reps} Archer push-up", "reps", push.sessions.map((s) => [s.day, s.sets]));
        const cases: [ExerciseSessions, string, FigureKind, number, string][] = [
            [BENCH, "Heaviest bench press yet: {lift}", "lift", 52_500, "/progress?view=exercises&key=bench_press"],
            [push, "Most reps of push-ups in one set yet: {reps}", "reps", 33, "/progress?view=exercises&key=push_up"],
            [plank, "Longest plank session yet: {seconds}", "seconds", 174, "/progress?view=exercises&key=plank"],
            [mine, "Most reps of reps archer push-up in one set yet: {reps}", "reps", 33, "/progress?view=exercises&key=m%3Aarcher0001"],
        ];
        for (const [e, title, kind, value, route] of cases) {
            const h = best(e)!;
            assert.equal(h.title, title);
            assert.deepEqual(tokens(h.title), [kind], "one token, and it is the figure's");
            assert.deepEqual(h.figures, { [kind]: { kind, value } });
            assert.deepEqual([h.body, h.route, h.action], [null, route, null]);
        }
        assert.equal(best(ex("x", "$& Curl", "weight", BENCH.sessions.map((s) => [s.day, s.sets])))?.title, "Heaviest $& curl yet: {lift}", "a name is put in as typed");
    });

    it("SNW-151: a time title says session, and a singular own name reads right", () => {
        const tread = ex("treadmill", "Treadmill", "time", [["2026-11-01", { seconds: 900 }], ["2026-11-10", { seconds: 1200 }], ["2026-11-20", { seconds: 1500 }], [TODAY, { seconds: 1800 }]]);
        assert.equal(best(tread)?.title, "Longest treadmill session yet: {seconds}");
        const archer = ex("m:archer0002", "Archer push-up", "reps", [["2026-11-01", { reps: 8 }], ["2026-11-10", { reps: 9 }], ["2026-11-20", { reps: 10 }], [TODAY, { reps: 12 }]]);
        assert.equal(best(archer)?.title, "Most reps of archer push-up in one set yet: {reps}");
    });

    it("says nothing about sets with added weight", () => {
        const weighted = ex("push_up", "Push-ups", "reps", [["2026-11-01", { reps: 20 }], ["2026-11-10", { reps: 25 }], ["2026-11-20", { reps: 22 }], [TODAY, { reps: 40, weightG: 10_000 }]]);
        assert.equal(best(weighted), null, "40 reps with a vest isn't a push-up record");
        const mixed = ex("push_up", "Push-ups", "reps", [["2026-11-01", { reps: 20 }], ["2026-11-10", { reps: 25 }], ["2026-11-20", { reps: 22 }], [TODAY, [{ reps: 40, weightG: 10_000 }, { reps: 26 }]]]);
        assert.deepEqual(best(mixed)?.figures, { reps: { kind: "reps", value: 26 } }, "the plain set counts");
        const vest = ex("plank", "Plank", "time", [["2026-11-01", { seconds: 60, weightG: 5_000 }], ["2026-11-10", { seconds: 75, weightG: 5_000 }], ["2026-11-20", { seconds: 80 }], [TODAY, { seconds: 90 }]]);
        assert.equal(best(vest), null, "weighted sessions aren't earlier sessions for the floor");
    });

    it("the sessions before the week, summed up as the read sends them, find the same records (SNW-165)", () => {
        const FROM = addDays(TODAY, -6);
        const figure = (m: ExerciseMeasure, s: ExerciseSet) => (m === "weight" ? s.weightG ?? 0 : m === "reps" ? s.reps ?? 0 : s.seconds ?? 0);
        const summed = (e: ExerciseSessions): ExerciseSessions => {
            const before = e.sessions.filter((s) => s.day < FROM).flatMap((s) => { const b = bestOf(e.measure, s.sets); return b ? [{ day: s.day, value: figure(e.measure, b) }] : []; });
            const sessions = e.sessions.filter((s) => s.day >= FROM);
            return before.length ? { ...e, sessions, earlier: { top: Math.max(...before.map((b) => b.value)), count: before.length, first: before[0].day } } : { ...e, sessions };
        };
        const at = (last: [string, ExerciseSet]) => ex("bench_press", "Bench press", "weight", [...early, last]);
        const reps = (key: string, name: string, last: string, n: number, extra: ExerciseSet = {}) => ex(key, name, "reps", [["2026-11-01", { reps: 20 }], ["2026-11-10", { reps: 25, ...extra }], ["2026-11-20", { reps: 22 }], [last, { reps: n }]]);
        const cases: ExerciseSessions[] = [
            BENCH, sessions(BENCH, 1),
            ex("bench_press", "Bench press", "weight", [["2026-11-13", kg(50)], ["2026-11-19", kg(47.5)], ["2026-11-26", kg(50)], [TODAY, kg(52.5)]]),
            ex("bench_press", "Bench press", "weight", [["2026-11-13", kg(50)], ["2026-11-19", kg(47.5)], ["2026-11-26", kg(50)], ["2026-12-01", kg(45)], [TODAY, kg(52.5)]]),
            at([TODAY, kg(50)]), at([TODAY, kg(50, 12)]), at(["2026-11-27", kg(55)]), at(["2026-11-26", kg(55)]),
            ex("bench_press", "Bench press", "weight", [...BENCH.sessions.map((s) => [s.day, s.sets] as [string, ExerciseSet[]]), ["2026-12-05", kg(60)]]),
            ex("bench_press", "Bench press", "weight", [...early, ["2026-11-30", kg(52.5)], ["2026-12-02", kg(52.5)], [TODAY, kg(55)]]),
            reps("push_up", "Push-ups", "2026-12-02", 30), reps("push_up", "Push-ups", TODAY, 26, { weightG: 10_000 }), reps("m:archer0001", "Archer push-up", TODAY, 33),
            ex("plank", "Plank", "time", [["2026-11-01", { seconds: 60, weightG: 5_000 }], ["2026-11-10", { seconds: 75, weightG: 5_000 }], ["2026-11-20", { seconds: 80 }], [TODAY, { seconds: 90 }]]),
            ex("plank", "Plank", "time", [["2026-11-01", { seconds: 60 }], ["2026-11-10", { seconds: 75 }], ["2026-11-20", { seconds: 80 }], ["2026-11-29", { seconds: 90 }], [TODAY, { seconds: 95 }]]),
        ];
        for (const [i, e] of cases.entries()) assert.deepEqual(exerciseBests([summed(e)], FROM, TODAY), exerciseBests([e], FROM, TODAY), `case ${i}`);
        assert.deepEqual(bests(...cases.map(summed)), bests(...cases), "all together, in the same order");
        assert.ok(bests(...cases).length >= 5, "the cases hold records, not only misses");
    });

    it("a phone before it drops the highlight: its figure kinds are new", () => {
        const V1_KINDS: FigureKind[] = ["days", "weeks", "times", "count", "kcal", "weight", "glasses"];
        for (const k of ["lift", "reps", "seconds"] as const) assert.ok(!V1_KINDS.includes(k), k);
        assert.ok(Object.values(best(BENCH)!.figures).every((f) => !V1_KINDS.includes(f.kind)));
    });
});

// Small-features design 1: no advice, no praise, no "!", and numbers only through tokens.
const BANNED = /\b(healthy|unhealthy|ideal|earned|bad|great|well done|congrat\w*|amazing|awesome|proud|keep it up|should|try to)\b|!/i;
const templates = (v: unknown): string[] => (typeof v === "string" ? [v] : Object.values(v as object).flatMap(templates));

describe("highlight copy", () => {
    it("no template holds a digit", () => {
        for (const t of templates(COPY)) assert.ok(!/\d/.test(t), t);
    });
    it("no template advises, praises or exclaims", () => {
        for (const t of templates(COPY)) assert.ok(!BANNED.test(t), t);
    });
});
