import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import type { MealItemBody, NutrientKey } from "@snack-n-sweat/types";
import { NUTRIENT_KEYS } from "../data/nutrients";
import { dayNutrients, itemNutrients, mealNutrients, savedNutrients, type ItemNutrients, type OwnFigure, type TableFood } from "./nutrients";

// The cases live in a file the app's preview copy runs too (SNW-67 design 10.5, 16).
type Values = { n?: Record<string, number>; nAll?: number };
type Expect = Values & { miss?: Record<string, number>; missAll?: number; untracked?: string; meals?: number; trackedMeals?: number };
type Cases = {
    foods: Record<string, { kcal100: number } & Values>;
    items: { why: string; item: MealItemBody; own?: Record<string, OwnFigure>; expect: Expect }[];
    meals: { why: string; items: (Values | { untracked: string })[]; expect: Expect }[];
    days: { why: string; meals: Parameters<typeof dayNutrients>[0]; expect: Expect }[];
};
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "nutrients.cases.json"), "utf8")) as Cases;

const all = (v: number | undefined): Record<string, number> => (v === undefined ? {} : Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, v])));
const values = (v: Values) => ({ ...all(v.nAll), ...v.n });
const missOf = (e: Expect) => Object.fromEntries(Object.entries({ ...all(e.missAll), ...e.miss }).filter(([, c]) => c !== 0));
const foods: Record<string, TableFood> = Object.fromEntries(
    Object.entries(cases.foods).map(([id, f]) => {
        const known = values(f);
        return [id, f.n || f.nAll !== undefined ? { kcal100: f.kcal100, n: NUTRIENT_KEYS.map((k: NutrientKey) => known[k] ?? null) } : { kcal100: f.kcal100 }];
    }),
);
const itemOf = (v: Values | { untracked: string }): ItemNutrients => ("untracked" in v ? (v as ItemNutrients) : { n: values(v) });

describe("nutrient math, the cases the app's copy runs", () => {
    for (const c of cases.items) {
        it(`item: ${c.why}`, () => {
            const want = c.expect.untracked ? { untracked: c.expect.untracked } : { n: values(c.expect) };
            assert.deepEqual(itemNutrients(c.item, (id) => foods[id], (key) => c.own?.[key]), want);
        });
    }
    for (const c of cases.meals) {
        it(`meal: ${c.why}`, () => assert.deepEqual(mealNutrients(c.items.map(itemOf)), { n: values(c.expect), miss: missOf(c.expect) }));
    }
    for (const c of cases.days) {
        it(`day: ${c.why}`, () =>
            assert.deepEqual(dayNutrients(c.meals), { n: values(c.expect), miss: missOf(c.expect), meals: c.expect.meals, trackedMeals: c.expect.trackedMeals }));
    }
});

describe("itemNutrients", () => {
    it("gives whole 1/1000 units for any grams", () => {
        const roti: MealItemBody = { name: "roti", foodId: "fdc:1", source: "usda", qty: 1, unit: "piece", grams: 0, kcal: 0 };
        for (let grams = 1; grams <= 200; grams += 7) {
            const r = itemNutrients({ ...roti, grams, kcal: Math.round(2.97 * grams) }, (id) => foods[id]) as { n: Record<string, number> };
            for (const v of Object.values(r.n)) assert.ok(Number.isInteger(v), `${grams} g`);
        }
    });
});

describe("savedNutrients", () => {
    it("reads a meal whose items carry no nutrients as saved before them", () => {
        // Roti and dal makhani saved with nutrients, then PATCHed to roti only by a server from before them.
        const rolledBack = { nutrients: { n: { prot: 13_435 }, miss: {} }, items: [{ nutrients: undefined }] };
        assert.equal(savedNutrients(rolledBack), null);
        assert.deepEqual(savedNutrients({ ...rolledBack, items: [{ nutrients: { n: { prot: 6280 } } }] }), rolledBack.nutrients);
    });
});
