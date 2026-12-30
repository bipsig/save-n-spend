import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withinNutrientTarget, withinTarget } from "./dayFacts";

describe("day facts", () => {
    const base = { day: "2026-12-21", today: "2026-12-30", meals: 2, eatenKcal: 2000, kcalTarget: 2000 };
    it("counts a finished day eaten at or under the target", () => {
        assert.equal(withinTarget(base), true);
        assert.equal(withinTarget({ ...base, eatenKcal: 2001 }), false);
    });
    it("has no answer with no target, no meal, or a day not over", () => {
        assert.equal(withinTarget({ ...base, kcalTarget: null }), null);
        assert.equal(withinTarget({ ...base, meals: 0, eatenKcal: 0 }), null);
        assert.equal(withinTarget({ ...base, day: base.today }), null);
    });
    it("judges a nutrient the same way, and not on a day it isn't fully known", () => {
        const n = { day: "2026-12-21", today: "2026-12-30", meals: 2, amount: 60_000, target: 60_000 };
        assert.equal(withinNutrientTarget(n), true);
        assert.equal(withinNutrientTarget({ ...n, amount: 60_001 }), false);
        assert.equal(withinNutrientTarget({ ...n, amount: null }), null);
        assert.equal(withinNutrientTarget({ ...n, target: null }), null);
        assert.equal(withinNutrientTarget({ ...n, day: n.today }), null);
    });
});
