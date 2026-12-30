import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { milestonesFrom } from "./weightMilestones";

/** One entry a day from 1 Dec, the weights in grams. */
const series = (...weights: number[]) => weights.map((weightG, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, weightG }));

describe("weight milestones", () => {
    const start = { day: "2026-12-01", weightG: 80_000 };

    it("reaches each quarter on the day the 7-entry average passes it, losing", () => {
        // 80 → 76: marks at 79, 78, 77. Steady 500 g a day down.
        const m = milestonesFrom(series(80_000, 79_500, 79_000, 78_500, 78_000, 77_500, 77_000, 76_500, 76_000, 75_500, 75_000), start, 76_000);
        // Averages: 80, 79.75, 79.5, 79.25, 79, 78.75, 78.5, 78, 77.5, 77, 76.5.
        assert.deepEqual(m.reached, [
            { quarter: 1, day: "2026-12-05" },
            { quarter: 2, day: "2026-12-08" },
            { quarter: 3, day: "2026-12-10" },
        ]);
        assert.deepEqual(m.start, start);
    });

    it("works the same way gaining", () => {
        const m = milestonesFrom(series(60_000, 61_000, 62_000, 63_000), { day: "2026-12-01", weightG: 60_000 }, 64_000);
        // Averages 60, 60.5, 61, 61.5: a quarter (61) on the 3rd.
        assert.deepEqual(m.reached, [{ quarter: 1, day: "2026-12-03" }]);
    });

    it("doesn't count a single low day", () => {
        const m = milestonesFrom(series(80_000, 80_000, 80_000, 76_000, 80_000), start, 76_000);
        // The 4th's average is 79: a quarter, from the average, not half from the one low entry.
        assert.deepEqual(m.reached, [{ quarter: 1, day: "2026-12-04" }]);
    });

    it("keeps a quarter reached when the average moves back", () => {
        const m = milestonesFrom(series(80_000, 78_000, 78_000, 81_000, 81_000, 81_000), start, 76_000);
        // Averages: 80, 79, 78.67 … then up past 80 again.
        assert.deepEqual(m.reached, [{ quarter: 1, day: "2026-12-02" }]);
    });

    it("counts only entries on or after the start", () => {
        const m = milestonesFrom(series(70_000, 70_000, 80_000, 80_000), { day: "2026-12-03", weightG: 80_000 }, 76_000);
        assert.deepEqual(m.reached, [], "the 70 kg days before the start don't pull the average");
    });

    it("has none under 2 kg to go, with the start equal to the target, or with no start or target", () => {
        assert.deepEqual(milestonesFrom(series(80_000, 79_000), start, 78_100).reached, []);
        assert.deepEqual(milestonesFrom(series(80_000, 79_000), start, 78_000).reached, [{ quarter: 1, day: "2026-12-02" }], "2 kg is enough");
        assert.deepEqual(milestonesFrom(series(80_000), start, 80_000).reached, []);
        assert.deepEqual(milestonesFrom(series(80_000), null, 76_000), { start: null, reached: [] });
        assert.deepEqual(milestonesFrom(series(80_000), start, null), { start: null, reached: [] });
    });
});
