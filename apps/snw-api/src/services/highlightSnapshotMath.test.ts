import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    bucketOf, daysLoggedIn, goalWeeks, loggingRuns, monthCounts, nutrientRun, previousMonth, repeatedMeals, runsOf, targetRun, waterRun, windowsAt, WINDOW,
    type MealDay, type NutrientDayAmount,
} from "./highlightSnapshotMath";
import { addDays } from "../utils/timezone";

/** `n` days ending `end`, each with one meal of `kcal`. */
const days = (end: string, n: number, kcal = 1800): MealDay[] => Array.from({ length: n }, (_, i) => ({ day: addDays(end, i + 1 - n), meals: 1, kcal }));

describe("highlight snapshot math", () => {
    it("cuts today and the windows in the account's zone: 00:30 on 1 Jan in Kolkata is the new year", () => {
        const w = windowsAt(new Date("2026-12-31T19:00:00Z"), "Asia/Kolkata");
        assert.equal(w.today, "2027-01-01");
        assert.equal(w.repeatFrom, "2026-12-19", "14 days, today included");
        assert.equal(w.workoutsFrom, "2026-01-01", "13 months, this one included");
        assert.equal(windowsAt(new Date("2026-12-31T19:00:00Z"), "Europe/London").today, "2026-12-31", "the same instant in London is still the old year");
        assert.equal(previousMonth("2027-01"), "2026-12");
    });

    it("never counts today within the target, and a gap or an over day breaks the run", () => {
        const today = "2026-12-30";
        const run = targetRun([...days("2026-12-29", 4), { day: today, meals: 1, kcal: 100 }], today, 2000);
        assert.deepEqual(run, { start: "2026-12-26", end: "2026-12-29", length: 4 }, "today, under the target, doesn't count");
        const gap = days("2026-12-29", 6).filter((d) => d.day !== "2026-12-27");
        assert.equal(targetRun(gap, today, 2000)?.length, 2);
        const over = days("2026-12-29", 6).map((d) => (d.day === "2026-12-29" ? { ...d, kcal: 2001 } : d));
        assert.equal(targetRun(over, today, 2000), null, "a run must end yesterday; an over day ends it");
        assert.equal(targetRun(days("2026-12-29", 6), today, null), null, "no target, no run");
    });

    it("the logging run still going ends today or yesterday, with the longest one before it", () => {
        const today = "2026-12-30";
        const mealDays = [...days("2026-11-20", 9), ...days("2026-12-29", 12)];
        assert.deepEqual(loggingRuns(mealDays, today), { current: { start: "2026-12-18", end: "2026-12-29", length: 12 }, bestEarlier: 9 });
        assert.deepEqual(loggingRuns(days("2026-12-27", 5), today), { current: null, bestEarlier: 5 }, "two days without a meal: nothing is still going");
        assert.equal(runsOf(["2026-12-03", "2026-12-01", "2026-12-02", "2026-12-05"]).length, 2);
    });

    it("water runs end today once reached, else yesterday", () => {
        const today = "2026-12-30";
        const water = [{ day: "2026-12-27", glasses: 8 }, { day: "2026-12-28", glasses: 9 }, { day: "2026-12-29", glasses: 8 }, { day: today, glasses: 3 }];
        assert.equal(waterRun(water, today, 8)?.length, 3);
        assert.equal(waterRun([...water.slice(0, 3), { day: today, glasses: 8 }], today, 8)?.length, 4);
        assert.equal(waterRun(water, today, null), null);
    });

    it("a Reach nutrient run ends today once reached, else yesterday; a Limit run ends yesterday (SNW-113)", () => {
        const today = "2026-12-30";
        /** `n` days ending `end`, each one meal with `amount` g of protein, fully known. */
        const prot = (end: string, n: number, grams: number): NutrientDayAmount[] =>
            Array.from({ length: n }, (_, i) => ({ day: addDays(end, i + 1 - n), meals: 1, amount: grams * 1000, missing: false }));
        const todayAt = (grams: number, missing = false): NutrientDayAmount => ({ day: today, meals: 2, amount: grams * 1000, missing });

        assert.deepEqual(nutrientRun([...prot("2026-12-29", 4, 70), todayAt(65)], today, 60_000, "reach"), { start: "2026-12-26", end: today, length: 5 }, "today reached counts");
        assert.deepEqual(nutrientRun([...prot("2026-12-29", 4, 70), todayAt(20)], today, 60_000, "reach"), { start: "2026-12-26", end: "2026-12-29", length: 4 }, "today not yet reached: the run ends yesterday");
        assert.equal(nutrientRun([...prot("2026-12-29", 4, 70), todayAt(70, true)], today, 60_000, "reach")?.length, 5, "partly known today, already over it");
        assert.equal(nutrientRun(prot("2026-12-28", 4, 70), today, 60_000, "reach"), null, "no meal yesterday ends it");

        assert.deepEqual(nutrientRun([...prot("2026-12-29", 4, 50), todayAt(10)], today, 60_000, "limit"), { start: "2026-12-26", end: "2026-12-29", length: 4 }, "today never counts for a Limit");
        assert.equal(nutrientRun(prot("2026-12-29", 4, 70), today, 60_000, "limit"), null, "over a Limit isn't met");
        assert.equal(nutrientRun(prot("2026-12-29", 4, 50), today, 60_000, "reach"), null, "under a Reach isn't met");

        const unknown = prot("2026-12-29", 6, 70).map((d) => (d.day === "2026-12-27" ? { ...d, amount: 30_000, missing: true } : d));
        assert.equal(nutrientRun(unknown, today, 60_000, "reach")?.length, 2, "a day not known breaks a run");
        const limitUnknown = prot("2026-12-29", 6, 50).map((d) => (d.day === "2026-12-27" ? { ...d, missing: true } : d));
        assert.equal(nutrientRun(limitUnknown, today, 60_000, "limit")?.length, 2);
        assert.equal(nutrientRun(prot("2026-12-29", 6, 70), today, null, "reach"), null, "no target, no run");
    });

    it("reads 60 days of nutrients, cut in the account's zone", () => {
        const w = windowsAt(new Date("2026-12-31T19:00:00Z"), "Asia/Kolkata");
        assert.equal(WINDOW.nutrientDays, 60);
        assert.equal(w.nutrientsFrom, "2026-11-03", "60 days ending 1 Jan, today included");
    });

    it("weeks are ISO weeks, ending last week", () => {
        // Wednesday 30 Dec 2026: last week is 21 to 27 Dec.
        const w = [
            { day: "2026-12-07", count: 2 }, { day: "2026-12-14", count: 1 }, { day: "2026-12-20", count: 2 },
            { day: "2026-12-21", count: 2 }, { day: "2026-12-27", count: 1 }, { day: "2026-12-29", count: 5 },
        ];
        assert.deepEqual(goalWeeks(w, "2026-12-30", 3), { start: "2026-12-14", weeks: 2 }, "the week of 14 Dec has 3 (Mon 14 and Sun 20); this week doesn't count yet");
        assert.equal(goalWeeks(w, "2026-12-30", null), null);
    });

    it("counts only months that had a workout, and a month's days in February", () => {
        const counts = monthCounts([{ day: "2026-10-03", count: 2 }, { day: "2026-12-01", count: 1 }, { day: "2026-12-30", count: 0 }]);
        assert.deepEqual([...counts], [["2026-10", 2], ["2026-12", 1]], "November is absent, not 0");
        assert.equal(daysLoggedIn(days("2028-03-01", 31), "2028-02"), 29, "a leap February has 29 days");
        assert.equal(daysLoggedIn(days("2027-03-01", 30), "2027-02"), 28);
        assert.equal(previousMonth("2028-03"), "2028-02");
    });

    it("buckets", () => {
        assert.equal(bucketOf(2, [3, 5, 7]), null);
        assert.equal(bucketOf(6, [3, 5, 7]), 5);
        assert.equal(bucketOf(99, [3, 5, 7]), 7);
    });

    it("groups repeats by signature, leaving out usual meals", () => {
        const m = (id: string, signature: string, at: number) => ({ id, signature, line: id, eatenAt: at });
        const out = repeatedMeals([m("a", "x", 1), m("b", "x", 3), m("c", "y", 2), m("d", "y", 4), m("e", "y", 5)], new Set());
        assert.deepEqual(out.map((g) => [g.signature, g.times, g.newest.id]), [["y", 3, "e"], ["x", 2, "b"]]);
        assert.deepEqual(repeatedMeals([m("a", "x", 1), m("b", "x", 3)], new Set(["x"])), []);
    });
});
