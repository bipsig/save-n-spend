import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { average, firstDay, weekIsOver, weekState, weightChange, type WeekDay } from "./weekMath";
import { addDays, dayKeyInZone } from "../utils/timezone";

const START = "2026-12-21";
const blank = (day: string): WeekDay => ({ day, meals: 0, eatenKcal: 0, workouts: 0, weightG: null });
const week = (patch: Record<number, Partial<WeekDay>> = {}): WeekDay[] =>
    Array.from({ length: 7 }, (_, i) => ({ ...blank(addDays(START, i)), ...patch[i] }));

describe("week maths", () => {
    it("is over only once its Sunday is over in the user's zone", () => {
        // Monday 00:10 in Kolkata is still Sunday 18:40 in UTC.
        const mondayKolkata = dayKeyInZone(new Date("2026-12-27T18:40:00Z"), "Asia/Kolkata");
        assert.equal(mondayKolkata, "2026-12-28");
        assert.equal(weekIsOver(START, mondayKolkata), true);
        assert.equal(weekIsOver("2026-12-28", mondayKolkata), false, "the week that just began");
        // The same instant in London is Sunday evening: the week isn't over there.
        assert.equal(weekIsOver(START, dayKeyInZone(new Date("2026-12-27T18:40:00Z"), "Europe/London")), false);
        // Sunday 23:50 in Kolkata.
        assert.equal(weekIsOver(START, dayKeyInZone(new Date("2026-12-27T18:20:00Z"), "Asia/Kolkata")), false);
    });

    it("crosses a year end as calendar days", () => {
        assert.equal(addDays("2026-12-28", 6), "2027-01-03");
        assert.equal(weekIsOver("2026-12-28", "2027-01-04"), true);
    });

    it("averages over the days with a meal only, a 0 kcal day with a meal counting", () => {
        const food = average(week({ 0: { meals: 2, eatenKcal: 1900 }, 1: { meals: 1, eatenKcal: 0 }, 2: { meals: 3, eatenKcal: 2101 } }));
        assert.deepEqual([food.loggedDays, food.countedDays, food.avgKcal], [3, 7, Math.round(4001 / 3)]);
        assert.deepEqual(food.days.slice(0, 4).map((d) => d.kcal), [1900, 0, 2101, null], "no meal is null, never 0");
    });

    it("gives no average with no meal", () => {
        const food = average(week({ 3: { workouts: 1 } }));
        assert.deepEqual([food.loggedDays, food.avgKcal], [0, null]);
    });

    it("tells a first week, a full one and an empty one apart", () => {
        assert.equal(weekState(week(), "2026-11-01"), "empty");
        assert.equal(weekState(week({ 4: { weightG: 71_000 } }), "2026-11-01"), "full");
        assert.equal(weekState(week({ 4: { meals: 1, eatenKcal: 300 } }), "2026-12-23"), "first");
        assert.equal(firstDay(START, "first", "2026-12-23"), "2026-12-23");
        // A restore brought a meal from before the account was made: counted as a normal week.
        assert.equal(weekState(week({ 0: { meals: 1, eatenKcal: 300 } }), "2026-12-23"), "full");
        assert.equal(firstDay(START, "full", "2026-12-23"), START);
        // Made on the Monday: the whole week counts anyway.
        assert.equal(weekState(week({ 0: { meals: 1, eatenKcal: 300 } }), START), "full");
        // A week that ended before the account, with restored entries in it, reads as a normal week.
        assert.equal(weekState(week({ 2: { workouts: 1 } }), "2027-01-10"), "full");
    });

    it("measures weight from the last weigh-in before the week, up to 28 days back", () => {
        const sun20 = { day: "2026-12-20", weightG: 71_600 };
        const w = weightChange([{ day: "2026-12-27", weightG: 71_200 }], sun20, true, START);
        assert.deepEqual(w, { weighIns: 1, lastG: 71_200, lastDay: "2026-12-27", previousG: 71_600, previousDay: "2026-12-20", changeG: -400, firstEver: false });

        const none = weightChange([], sun20, true, START);
        assert.deepEqual([none.weighIns, none.lastG, none.changeG, none.firstEver], [0, null, null, false]);

        const first = weightChange([{ day: "2026-12-24", weightG: 74_000 }], null, false, START);
        assert.deepEqual([first.changeG, first.firstEver], [null, true]);

        // 28 days before the Monday still counts; 29 doesn't.
        assert.equal(weightChange([{ day: "2026-12-27", weightG: 71_000 }], { day: addDays(START, -28), weightG: 72_000 }, true, START).changeG, -1000);
        const old = weightChange([{ day: "2026-12-27", weightG: 71_000 }], { day: addDays(START, -29), weightG: 72_000 }, true, START);
        assert.deepEqual([old.previousG, old.changeG, old.firstEver], [null, null, false]);

        // Two in the week: the last one counts, whatever order they come in.
        const two = weightChange([{ day: "2026-12-27", weightG: 71_000 }, { day: "2026-12-22", weightG: 71_900 }], sun20, true, START);
        assert.deepEqual([two.weighIns, two.lastDay, two.changeG], [2, "2026-12-27", -600]);
    });
});
