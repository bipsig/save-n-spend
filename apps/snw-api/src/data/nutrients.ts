// The tracked nutrients (SNW-67 design 2), one list for the table build, the server's math and
// the replies. The order is the food table's `n` order: append only, or bump the table version.

import type { NutrientInfo, NutrientKey, TargetKind } from "@snack-n-sweat/types";

export interface Nutrient extends NutrientInfo {
    /** USDA FoodData Central nutrient number. */
    fdc: string;
    /** Highest believable per-100 g value in the unit; above it the build fails (a unit slip, not a judgement). */
    max100: number;
    /** The kind a target reads as when none was saved for it (`DEFAULT_KIND`). */
    kind: TargetKind;
}

export const TARGET_KINDS = ["reach", "limit"] as const satisfies readonly TargetKind[];

/**
 * SNW-113 design 2.2: where a new target's Reach | Limit control starts, never an amount. Reach
 * for protein, fibre, every vitamin and mineral, and water; the rest Limit. The app keeps a copy
 * (`lib/nutrients/list.ts`) that a test reads against this one as text.
 */
export const DEFAULT_KIND: Readonly<Record<NutrientKey, TargetKind>> = {
    prot: "reach", carb: "limit", fat: "limit", fib: "reach", sug: "limit", sat: "limit", na: "limit", chol: "limit",
    mufa: "limit", pufa: "limit", ca: "reach", fe: "reach", mg: "reach", p: "reach", k: "reach", zn: "reach", cu: "reach", se: "reach",
    va: "reach", vc: "reach", vd: "reach", ve: "reach", vk: "reach", b1: "reach", b2: "reach", b3: "reach", b6: "reach", fol: "reach", b12: "reach", chln: "reach",
    caf: "limit", alc: "limit", h2o: "reach",
};

const n = (key: NutrientKey, name: string, unit: Nutrient["unit"], fdc: string, tier: 1 | 2, digits: number, max100: number): Nutrient =>
    ({ key, name, unit, tier, digits, fdc, max100, kind: DEFAULT_KIND[key] });

export const NUTRIENTS: readonly Nutrient[] = [
    n("prot", "Protein", "g", "203", 1, 1, 100),
    n("carb", "Carbs", "g", "205", 1, 1, 100),
    n("fat", "Fat", "g", "204", 1, 1, 100),
    n("fib", "Fibre", "g", "291", 1, 1, 100),
    n("sug", "Sugars", "g", "269", 1, 1, 100),
    n("sat", "Saturated fat", "g", "606", 1, 1, 100),
    n("na", "Sodium", "mg", "307", 1, 0, 40_000),
    n("chol", "Cholesterol", "mg", "601", 1, 0, 5_000),
    n("mufa", "Monounsaturated fat", "g", "645", 2, 1, 100),
    n("pufa", "Polyunsaturated fat", "g", "646", 2, 1, 100),
    n("ca", "Calcium", "mg", "301", 2, 0, 10_000),
    n("fe", "Iron", "mg", "303", 2, 1, 1_000),
    n("mg", "Magnesium", "mg", "304", 2, 0, 5_000),
    n("p", "Phosphorus", "mg", "305", 2, 0, 5_000),
    n("k", "Potassium", "mg", "306", 2, 0, 20_000),
    n("zn", "Zinc", "mg", "309", 2, 1, 1_000),
    n("cu", "Copper", "mg", "312", 2, 2, 100),
    n("se", "Selenium", "µg", "317", 2, 0, 5_000),
    n("va", "Vitamin A", "µg", "320", 2, 0, 50_000),
    n("vc", "Vitamin C", "mg", "401", 2, 0, 5_000),
    n("vd", "Vitamin D", "µg", "328", 2, 1, 1_000),
    n("ve", "Vitamin E", "mg", "323", 2, 1, 1_000),
    n("vk", "Vitamin K", "µg", "430", 2, 0, 5_000),
    n("b1", "Thiamin (B1)", "mg", "404", 2, 2, 100),
    n("b2", "Riboflavin (B2)", "mg", "405", 2, 2, 100),
    n("b3", "Niacin (B3)", "mg", "406", 2, 1, 500),
    n("b6", "Vitamin B6", "mg", "415", 2, 2, 50),
    n("fol", "Folate", "µg", "435", 2, 0, 10_000),
    n("b12", "Vitamin B12", "µg", "418", 2, 1, 1_000),
    n("chln", "Choline", "mg", "421", 2, 0, 5_000),
    n("caf", "Caffeine", "mg", "262", 2, 0, 10_000),
    n("alc", "Alcohol", "g", "221", 2, 1, 100),
    n("h2o", "Water", "g", "255", 2, 1, 100),
];

export const NUTRIENT_KEYS: readonly NutrientKey[] = NUTRIENTS.map((x) => x.key);

/**
 * The highest daily target (and own figure per unit) taken, in the unit: only a typo catch, so
 * each is far above anything eaten in a day ("That's more than 1,000 g"). Never shown as advice.
 */
export const NUTRIENT_CEILING: Readonly<Record<NutrientKey, number>> = {
    prot: 1_000, carb: 2_000, fat: 1_000, fib: 1_000, sug: 2_000, sat: 1_000, na: 50_000, chol: 10_000,
    mufa: 1_000, pufa: 1_000, ca: 20_000, fe: 1_000, mg: 10_000, p: 20_000, k: 50_000, zn: 1_000, cu: 100, se: 5_000,
    va: 50_000, vc: 10_000, vd: 1_000, ve: 5_000, vk: 10_000, b1: 1_000, b2: 1_000, b3: 5_000, b6: 1_000, fol: 10_000, b12: 10_000, chln: 20_000,
    caf: 10_000, alc: 1_000, h2o: 20_000,
};

/** What an own figure can carry (design 7.1): the Main nutrients a pack label shows. */
export const OWN_NUTRIENT_KEYS = ["prot", "carb", "fat", "fib", "sug", "sat", "na", "chol"] as const satisfies readonly NutrientKey[];

/** What the table and the export say about each place in `n`. */
export const nutrientHeader = (): NutrientInfo[] => NUTRIENTS.map(({ key, name, unit, tier, digits }) => ({ key, name, unit, tier, digits }));
