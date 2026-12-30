// The tracked nutrients (SNW-67 design 2), one list for the table build, the server's math and
// the replies. The order is the food table's `n` order: append only, or bump the table version.

import type { NutrientInfo, NutrientKey } from "@snack-n-sweat/types";

export interface Nutrient extends NutrientInfo {
    /** USDA FoodData Central nutrient number. */
    fdc: string;
    /** Highest believable per-100 g value in the unit; above it the build fails (a unit slip, not a judgement). */
    max100: number;
}

const n = (key: NutrientKey, name: string, unit: Nutrient["unit"], fdc: string, tier: 1 | 2, digits: number, max100: number): Nutrient =>
    ({ key, name, unit, tier, digits, fdc, max100 });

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

/** What the table and the export say about each place in `n`. */
export const nutrientHeader = (): NutrientInfo[] => NUTRIENTS.map(({ key, name, unit, tier, digits }) => ({ key, name, unit, tier, digits }));
