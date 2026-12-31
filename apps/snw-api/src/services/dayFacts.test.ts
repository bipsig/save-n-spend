import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { metNutrientTarget, withinTarget } from "./dayFacts";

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
});

describe("a nutrient's own target (SNW-113)", () => {
    const day = { day: "2026-12-21", today: "2026-12-30", meals: 2, amount: 60_000 as number | undefined, missing: false, target: 60_000 as number | null };
    const limit = { ...day, kind: "limit" as const };
    const reach = { ...day, kind: "reach" as const };

    it("a Limit is met on a finished, fully known day at or under it, as the v1 rule", () => {
        assert.equal(metNutrientTarget(limit), true);
        assert.equal(metNutrientTarget({ ...limit, amount: 59_000 }), true);
        assert.equal(metNutrientTarget({ ...limit, amount: 60_001 }), false);
        assert.equal(metNutrientTarget({ ...limit, missing: true }), null, "a meal without the figure could add any amount");
        assert.equal(metNutrientTarget({ ...limit, amount: undefined, missing: true }), null);
        assert.equal(metNutrientTarget({ ...limit, day: limit.today }), null, "today isn't over");
        assert.equal(metNutrientTarget({ ...limit, day: limit.today, amount: 1 }), null, "not even well under it");
    });

    it("a Reach is met at or over it, and judged on the known part when that part is enough", () => {
        assert.equal(metNutrientTarget(reach), true, "at the target");
        assert.equal(metNutrientTarget({ ...reach, amount: 80_000 }), true);
        assert.equal(metNutrientTarget({ ...reach, amount: 59_999 }), false, "under it, fully known");
        assert.equal(metNutrientTarget({ ...reach, amount: 40_000, missing: true }), null, "under it with a part not known: not judged");
        assert.equal(metNutrientTarget({ ...reach, amount: 70_000, missing: true }), true, "over it with a part not known: a missing part can only add");
        assert.equal(metNutrientTarget({ ...reach, amount: undefined, missing: true }), null, "no meal has the figure");
    });

    it("a Reach counts today once reached, and leaves today open until then", () => {
        assert.equal(metNutrientTarget({ ...reach, day: reach.today }), true);
        assert.equal(metNutrientTarget({ ...reach, day: reach.today, amount: 62_000, missing: true }), true);
        assert.equal(metNutrientTarget({ ...reach, day: reach.today, amount: 30_000 }), null, "today under it can still be reached");
    });

    it("has no answer with no target, no meal, or a day after today, for either kind", () => {
        for (const k of [limit, reach]) {
            assert.equal(metNutrientTarget({ ...k, target: null }), null);
            assert.equal(metNutrientTarget({ ...k, meals: 0, amount: undefined }), null);
            assert.equal(metNutrientTarget({ ...k, day: "2026-12-31" }), null);
        }
    });
});
