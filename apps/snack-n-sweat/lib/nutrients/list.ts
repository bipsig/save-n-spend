// The tracked nutrients (SNW-67 design 2) as the app shows them: snw-api's NUTRIENTS list without
// its build fields, in the food table's `n` order. A test reads snw-api's list as text and checks
// this one matches it. The app needs its own copy: a day's figures come from the server with keys
// only, and the screens must name them before the food table has ever downloaded.
import type { NutrientInfo, NutrientKey, TargetKind } from '@snack-n-sweat/types'

const n = (key: NutrientKey, name: string, unit: NutrientInfo['unit'], tier: 1 | 2, digits: number): NutrientInfo => ({ key, name, unit, tier, digits })

export const NUTRIENTS: readonly NutrientInfo[] = [
  n('prot', 'Protein', 'g', 1, 1),
  n('carb', 'Carbs', 'g', 1, 1),
  n('fat', 'Fat', 'g', 1, 1),
  n('fib', 'Fibre', 'g', 1, 1),
  n('sug', 'Sugars', 'g', 1, 1),
  n('sat', 'Saturated fat', 'g', 1, 1),
  n('na', 'Sodium', 'mg', 1, 0),
  n('chol', 'Cholesterol', 'mg', 1, 0),
  n('mufa', 'Monounsaturated fat', 'g', 2, 1),
  n('pufa', 'Polyunsaturated fat', 'g', 2, 1),
  n('ca', 'Calcium', 'mg', 2, 0),
  n('fe', 'Iron', 'mg', 2, 1),
  n('mg', 'Magnesium', 'mg', 2, 0),
  n('p', 'Phosphorus', 'mg', 2, 0),
  n('k', 'Potassium', 'mg', 2, 0),
  n('zn', 'Zinc', 'mg', 2, 1),
  n('cu', 'Copper', 'mg', 2, 2),
  n('se', 'Selenium', 'µg', 2, 0),
  n('va', 'Vitamin A', 'µg', 2, 0),
  n('vc', 'Vitamin C', 'mg', 2, 0),
  n('vd', 'Vitamin D', 'µg', 2, 1),
  n('ve', 'Vitamin E', 'mg', 2, 1),
  n('vk', 'Vitamin K', 'µg', 2, 0),
  n('b1', 'Thiamin (B1)', 'mg', 2, 2),
  n('b2', 'Riboflavin (B2)', 'mg', 2, 2),
  n('b3', 'Niacin (B3)', 'mg', 2, 1),
  n('b6', 'Vitamin B6', 'mg', 2, 2),
  n('fol', 'Folate', 'µg', 2, 0),
  n('b12', 'Vitamin B12', 'µg', 2, 1),
  n('chln', 'Choline', 'mg', 2, 0),
  n('caf', 'Caffeine', 'mg', 2, 0),
  n('alc', 'Alcohol', 'g', 2, 1),
  n('h2o', 'Water', 'g', 2, 1),
]

export const NUTRIENT_KEYS: readonly NutrientKey[] = NUTRIENTS.map((x) => x.key)

export const NUTRIENT: Record<NutrientKey, NutrientInfo> = Object.fromEntries(NUTRIENTS.map((x) => [x.key, x])) as Record<NutrientKey, NutrientInfo>

export const isNutrientKey = (s: unknown): s is NutrientKey => typeof s === 'string' && (NUTRIENT_KEYS as readonly string[]).includes(s)

/** A name inside a sentence: "fibre", "thiamin (B1)", but "Vitamin C" as written. */
export const midName = ({ name }: Pick<NutrientInfo, 'name'>): string =>
  name.startsWith('Vitamin') ? name : name[0].toLowerCase() + name.slice(1)

/** Calories count as one of the nutrients a day lists: "All 34 nutrients". */
export const NUTRIENT_COUNT = NUTRIENTS.length + 1

/** The full list's sections (design 9.2): Main, then vitamins and minerals, then the rest. */
export const SECTIONS: readonly { title: string; keys: readonly NutrientKey[] }[] = [
  { title: 'Main', keys: NUTRIENT_KEYS.filter((k) => NUTRIENT[k].tier === 1) },
  { title: 'Vitamins and minerals', keys: ['ca', 'fe', 'mg', 'p', 'k', 'zn', 'cu', 'se', 'va', 'vc', 'vd', 've', 'vk', 'b1', 'b2', 'b3', 'b6', 'fol', 'b12', 'chln'] },
  { title: 'Other', keys: ['mufa', 'pufa', 'caf', 'alc', 'h2o'] },
]

/** Today's card always lists these, then any nutrient with a target (design Q8). */
export const ALWAYS_SHOWN: readonly NutrientKey[] = ['prot', 'carb', 'fat']

/** SNW-113: the kind a target reads as when the server sent none for it. snw-api's DEFAULT_KIND,
 *  which a test reads as text. */
export const DEFAULT_KIND: Readonly<Record<NutrientKey, TargetKind>> = {
  prot: 'reach', carb: 'limit', fat: 'limit', fib: 'reach', sug: 'limit', sat: 'limit', na: 'limit', chol: 'limit',
  mufa: 'limit', pufa: 'limit', ca: 'reach', fe: 'reach', mg: 'reach', p: 'reach', k: 'reach', zn: 'reach', cu: 'reach', se: 'reach',
  va: 'reach', vc: 'reach', vd: 'reach', ve: 'reach', vk: 'reach', b1: 'reach', b2: 'reach', b3: 'reach', b6: 'reach', fol: 'reach', b12: 'reach', chln: 'reach',
  caf: 'limit', alc: 'limit', h2o: 'reach',
}
