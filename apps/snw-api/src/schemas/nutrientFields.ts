import { z } from "./z";
import type { NutrientKey } from "@snack-n-sweat/types";
import { NUTRIENT_CEILING, NUTRIENT_KEYS, NUTRIENTS, OWN_NUTRIENT_KEYS } from "../data/nutrients";

// Nutrient amounts as a body sends them (SNW-67 design 6, 7.1): 1/1000 of each unit, sparse.
// Its own file so mealSchema (own figures) and nutrientSchema (targets) both import it.

const INFO = Object.fromEntries(NUTRIENTS.map((x) => [x.key, x])) as Record<NutrientKey, (typeof NUTRIENTS)[number]>;

/** One amount up to the ceiling: a target is above 0, a label's figure can be 0. */
const amount = (key: NutrientKey, target: boolean) => z.number()
    .int(`${INFO[key].name} can have at most 3 decimals`)
    .min(target ? 1 : 0, target ? `${INFO[key].name}'s target is more than 0. Remove it instead` : `${INFO[key].name} can't be negative`)
    .max(NUTRIENT_CEILING[key] * 1000, `That's more than ${NUTRIENT_CEILING[key].toLocaleString("en-IN")} ${INFO[key].unit}`);

/** Only the keys sent; an unknown key is a 400, so a typo in a key never saves silently. */
const nutrientMap = (keys: readonly NutrientKey[], target: boolean) =>
    z.object(Object.fromEntries(keys.map((k) => [k, amount(k, target).optional()]))).strict();

/** PUT /nutrient-targets: the whole set, replaced. `{}` clears every target. */
export const nutrientTargetsBody = nutrientMap(NUTRIENT_KEYS, true);

/** An own figure's nutrients per unit: the Main ones, as on a pack label. */
export const ownNutrients = nutrientMap(OWN_NUTRIENT_KEYS, false);
