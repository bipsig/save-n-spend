import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Highlight } from "@snack-n-sweat/types";
import { addDays } from "../utils/timezone";
import { COPY, highlightsFrom, isWarmingUp, type HighlightSnapshot } from "./highlightRules";
import type { MealDay } from "./highlightSnapshotMath";

const TODAY = "2026-12-03";
const span = (from: string, to: string): string[] => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
};
const meals = (from: string, to: string, kcal = 1800): MealDay[] => span(from, to).map((day) => ({ day, meals: 1, kcal }));
const POHA = "chai|1|cup;poha|1|plate";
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
    nutrients: [{ key: "prot", target: 60_000, days: span("2026-11-28", "2026-12-02").map((day) => ({ day, meals: 2, amount: 50_000 })) }],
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
            "target_run:2026-11-01:30",
            "protein_run:2026-11-28:5",
            "water_run:2026-11-29:3",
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

    it("says nothing about a day over the target", () => {
        const s = { ...full(), mealDays: meals("2026-10-01", TODAY, 2600) };
        assert.equal(rule(s, "target_run"), null);
        assert.ok(fired(s).every((h) => !/target\b/.test(h.title) || h.ruleId === "weight_milestone" || h.ruleId === "protein_run"));
    });

    it("the milestone shows for 7 days from the day it was reached", () => {
        const m = (day: string) => ({ ...full(), milestones: { start: { day: "2026-10-01", weightG: 80_000 }, reached: [{ quarter: 1 as const, day }] } });
        assert.equal(rule(m("2026-11-27"), "weight_milestone")?.key, "weight_milestone:2026-10-01:1");
        assert.equal(rule(m("2026-11-26"), "weight_milestone"), null);
    });

    it("is total: no goals, no weights, no workouts, no meals", () => {
        const bare: HighlightSnapshot = {
            today: TODAY, since: "2026-01-01", goals: { kcalTarget: null, workoutsPerWeek: null, waterGlasses: null },
            mealDays: meals("2026-11-25", "2026-11-29"), workoutDays: [], waterDays: [], milestones: null, recentMeals: [], usual: { count: 0, signatures: [] }, nutrients: [],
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
