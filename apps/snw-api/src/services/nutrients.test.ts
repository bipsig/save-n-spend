import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MealItemBody } from "@snack-n-sweat/types";
import { NUTRIENTS, NUTRIENT_KEYS } from "../data/nutrients";
import { dayNutrients, itemNutrients, mealNutrients, savedNutrients, type TableFood } from "./nutrients";

// Made-up per-100 g figures: protein 11.3 g, sodium 512 mg, B12 0.4 µg, the rest not known.
const n = NUTRIENTS.map((x) => ({ prot: 11.3, na: 512, b12: 0.4 }[x.key as string] ?? null));
const foods: Record<string, TableFood> = {
    "fdc:1": { kcal100: 297, n },
    "recipe:x": { kcal100: 130, n: NUTRIENTS.map(() => 1) },
    "fdc:old": { kcal100: 100 },
};
const food = (id: string) => foods[id];
const roti = (over: Partial<MealItemBody> = {}): MealItemBody => ({ name: "roti", foodId: "fdc:1", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 238, ...over });

describe("itemNutrients", () => {
    it("scales per-100 g figures by grams into whole 1/1000 units, leaving unknowns out", () => {
        // 11.3 g × 0.8 = 9.04 g; 512 mg × 0.8 = 409.6 mg; 0.4 µg × 0.8 = 0.32 µg.
        assert.deepEqual(itemNutrients(roti(), food), { n: { prot: 9040, na: 409_600, b12: 320 } });
        assert.deepEqual(itemNutrients(roti({ grams: 33, kcal: 98 }), food), { n: { prot: 3729, na: 168_960, b12: 132 } });
        const r = itemNutrients(roti({ grams: 7, kcal: 21 }), food) as { n: Record<string, number> };
        for (const v of Object.values(r.n)) assert.ok(Number.isInteger(v));
    });

    it("tracks an item whose kcal is within 1 of the table's, and takes any other as typed by hand", () => {
        // 297 × 0.8 = 237.6, so 238 is the table's figure for 2 rotis.
        for (const kcal of [237, 238, 239]) assert.ok("n" in itemNutrients(roti({ kcal }), food), String(kcal));
        for (const kcal of [236, 240, 250]) assert.deepEqual(itemNutrients(roti({ kcal }), food), { untracked: "edited" }, String(kcal));
    });

    it("never tracks a rough guess, a food the table lacks, or a food with no figures", () => {
        assert.deepEqual(itemNutrients(roti({ source: "guess", foodId: null, kcal: 238 }), food), { untracked: "guess" });
        assert.deepEqual(itemNutrients(roti({ foodId: "fdc:999" }), food), { untracked: "noFigures" });
        assert.deepEqual(itemNutrients(roti({ foodId: null }), food), { untracked: "noFigures" });
        assert.deepEqual(itemNutrients(roti({ foodId: "fdc:old", kcal: 80 }), food), { untracked: "noFigures" });
    });

    it("tracks every value of a recipe", () => {
        const r = itemNutrients({ name: "x", foodId: "recipe:x", source: "recipe", qty: 1, unit: "katori", grams: 150, kcal: 195 }, food) as { n: Record<string, number> };
        assert.equal(Object.keys(r.n).length, NUTRIENT_KEYS.length);
        assert.equal(r.n.prot, 1500);
    });

    it("uses an own figure's nutrients per unit only when it has some and the kcal is its own", () => {
        const item: MealItemBody = { name: "poha", foodId: "mine:poha", source: "mine", qty: 1.5, unit: "plate", grams: 270, kcal: 405 };
        const own = (nutrientsPerUnit?: Record<string, number>) => (key: string) => (key === "poha" ? { kcalPerUnit: 270, nutrientsPerUnit } : undefined);
        assert.deepEqual(itemNutrients(item, food, own({ prot: 6000, na: 300_000 })), { n: { prot: 9000, na: 450_000 } });
        assert.deepEqual(itemNutrients(item, food, own()), { untracked: "noFigures" });
        assert.deepEqual(itemNutrients(item, food, own({})), { untracked: "noFigures" });
        assert.deepEqual(itemNutrients({ ...item, kcal: 500 }, food, own({ prot: 6000 })), { untracked: "noFigures" });
        assert.deepEqual(itemNutrients({ ...item, foodId: "mine:other" }, food, own({ prot: 6000 })), { untracked: "noFigures" });
        assert.deepEqual(itemNutrients(item, food), { untracked: "noFigures" }, "no own figures given");
    });
});

describe("mealNutrients and dayNutrients", () => {
    it("sums what the items know and counts, per nutrient, the items that lack it", () => {
        const m = mealNutrients([{ n: { prot: 9040, na: 409_600 } }, { n: { prot: 1000 } }, { untracked: "guess" }]);
        assert.deepEqual(m.n, { prot: 10_040, na: 409_600 });
        assert.equal(m.miss.prot, 1);
        assert.equal(m.miss.na, 2);
        assert.equal(m.miss.vc, 3);
        assert.equal(Object.keys(m.miss).length, NUTRIENT_KEYS.length);
    });

    it("keeps a known 0 apart from not known", () => {
        const m = mealNutrients([{ n: { sug: 0 } }]);
        assert.equal(m.n.sug, 0);
        assert.equal(m.miss.sug, undefined);
        assert.equal(m.n.prot, undefined);
    });

    it("gives a meal whose every item is untracked an empty n and a full miss", () => {
        const m = mealNutrients([{ untracked: "guess" }, { untracked: "edited" }]);
        assert.deepEqual(m.n, {});
        assert.deepEqual(m.miss, Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 2])));
    });

    it("counts a meal from before nutrients as lacking every one, and a partly tracked meal as lacking its gaps", () => {
        const items = [{ nutrients: {} }];
        const day = dayNutrients([
            { nutrients: { n: { prot: 9040 }, miss: {} }, items },
            { nutrients: { n: { prot: 1000 }, miss: { prot: 1 } }, items },
            { nutrients: null, items: [{}] },
            { nutrients: { n: {}, miss: { prot: 2 } }, items },
        ]);
        assert.equal(day.n.prot, 10_040);
        assert.equal(day.miss.prot, 3, "partly, before nutrients, and nothing known");
        assert.equal(day.miss.na, 4);
        assert.deepEqual([day.meals, day.trackedMeals], [4, 2]);
        assert.deepEqual(dayNutrients([]), { n: {}, miss: {}, meals: 0, trackedMeals: 0 });
    });

    it("counts a meal whose items carry no nutrients as saved before them, whatever its own figures say", () => {
        // Roti and dal makhani saved with nutrients, then PATCHed to roti only by a server from before them.
        const rolledBack = { nutrients: { n: { prot: 13_435 }, miss: {} }, items: [{ nutrients: undefined }] };
        assert.equal(savedNutrients(rolledBack), null);
        assert.deepEqual(savedNutrients({ ...rolledBack, items: [{ nutrients: { n: { prot: 6280 } } }] }), rolledBack.nutrients);
        const day = dayNutrients([rolledBack, { nutrients: { n: { prot: 6280 }, miss: {} }, items: [{ nutrients: { n: { prot: 6280 } } }] }]);
        assert.deepEqual([day.n.prot, day.miss.prot, day.trackedMeals], [6280, 1, 1]);
    });
});
