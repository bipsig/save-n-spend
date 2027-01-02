// Parsed words → meal items with grams and kcal from the food table (design 5.4, 5.5). The app
// works every table-backed kcal out itself from the food and the grams. Pure, so it's tested.
import { findFood, normalizeName, singularName, type FoodIndex } from '@/lib/api/data/findFood'
import type { Food, MealItem, MyFood } from '@snack-n-sweat/types'
import type { ParsedItem } from './ruleParser'

/** A row on the entry screen: a meal item, or a name the table doesn't have yet. */
export type DraftItem = MealItem & {
  key: string
  /** No food yet: the row says "Pick a dish" and the meal can't be saved with it. */
  unmatched?: boolean
  /** Grams came from a unit default, not the food's own portion: "Portion guessed, check the grams". */
  portionGuessed?: boolean
  /** The model's grams were under half or over double the food's usual portion, so the usual
   *  portion was used: "Portion checked, check the grams" (design 5.6). */
  portionChecked?: boolean
  /** A combined dish's part has no portion in the unit typed ("plate"): the row uses the
   *  food's usual unit and says so, so the meal doesn't quietly save smaller than typed. */
  unitNotUsed?: string
  /** The table food's own name, shown under the row ("USDA · Bread, chapati or roti"). */
  foodName?: string
}

let next = 0
const newKey = () => `i${Date.now().toString(36)}${(next++).toString(36)}`

export const kcalFor = (kcal100: number, grams: number): number => Math.round((kcal100 * grams) / 100)

/** Grams and millilitres: the quantity is the amount itself ("150 g"), never a count. */
export const isMeasured = (unit: string): boolean => unit === 'g' || unit === 'ml'

// shortcut: a few fats and honey, 1 g per ml for everything else (milk is 1.03); add a food
// here when a ml figure for it is found to be off.
const DENSITY: [RegExp, number][] = [[/^(?:[a-z ]+ )?oil$|^oil\b|^ghee$/, 0.92], [/^honey$/, 1.4]]

/** Grams in one millilitre of a food, by its name (a USDA name's first part: "Ghee, clarified butter"). */
export const gramsPerMl = (name: string): number => {
  const first = name.split(',')[0].trim().toLowerCase()
  return DENSITY.find(([re]) => re.test(first))?.[1] ?? 1
}

/** Grams for one unit of a food: its own portion, else the table's unit default (guessed). */
export const unitGrams = (food: Food, unit: string, defaults: Record<string, number>): { grams: number; guessed: boolean } => {
  if (unit === 'g') return { grams: 1, guessed: false }
  if (unit === 'ml') return { grams: gramsPerMl(food.name), guessed: false }
  const own = food.portions.find((p) => p.unit === unit)
  if (own) return { grams: own.grams, guessed: false }
  return { grams: defaults[unit] ?? 100, guessed: true }
}

// shortcut: one food so far; move this into the food table (an alias for a weight) when a
// second food needs it.
/** A weight of these means the dry food: "150 g oats" is raw oats, "a bowl of oats" is cooked. */
const BY_WEIGHT: Record<string, string> = { 'fdc:2708381': 'fdc:2708489' }

/** The food a typed weight of `food` means. */
export const forWeight = (food: Food, index: FoodIndex): Food => index.byId.get(BY_WEIGHT[food.id] ?? '') ?? food

/** Grams for a row with none, such as "ek bowl thukpa" with its kcal typed: the table's default
 *  for its unit, flagged "Portion guessed", so the server (grams at least 1) takes it. */
export const withPortion = <T extends DraftItem>(item: T, defaults: Record<string, number>): T =>
  item.grams >= 1
    ? item
    : { ...item, grams: Math.max(1, Math.round((item.qty > 0 ? item.qty : 1) * (isMeasured(item.unit) ? 1 : defaults[item.unit] ?? 100))), portionGuessed: true }

/** A dish the list lacks, with its kcal typed: a one-off figure of the person's (source `guess`,
 *  no food) until "Use this next time" saves it as Your figure. With no weight typed ("ek bowl
 *  thukpa") it takes its unit's default grams, flagged, so the meal and the figure can be saved. */
export const typedFigure = (d: DraftItem, defaults: Record<string, number>): DraftItem =>
  d.unmatched ? withPortion({ ...d, unmatched: undefined, source: 'guess', foodId: null }, defaults) : d

/** The units the app offers, in the order it prefers them when the text named none. Foods have no
 *  g or ml portion, so those two are never a food's default unit. */
export const APP_UNITS = ['piece', 'katori', 'bowl', 'plate', 'cup', 'glass', 'slice', 'spoon', 'serving', 'g', 'ml']

/** The unit a food is usually eaten in when the text named none: the first of the app's units
 *  the food has a portion for ("2 rotis" is 2 pieces, not 2 USDA servings), else its first. */
export const defaultUnit = (food: Food): string =>
  APP_UNITS.find((u) => food.portions.some((p) => p.unit === u)) ?? food.portions[0]?.unit ?? 'serving'

/** One food at a quantity and unit, as a meal item. */
export const itemForFood = (food: Food, name: string, qty: number, unit: string | null, defaults: Record<string, number>): DraftItem => {
  const u = unit ?? defaultUnit(food)
  const { grams, guessed } = unitGrams(food, u, defaults)
  const total = Math.max(1, Math.round(qty * grams))
  return {
    key: newKey(), name, foodId: food.id, source: food.source, qty, unit: u, grams: total, kcal: kcalFor(food.kcal100, total),
    foodName: food.name, ...(guessed ? { portionGuessed: true } : {}),
  }
}

/** What a row calls a food: a recipe by its name, a USDA food by the first part of its ("rice"). */
export const shortName = (food: Food): string => (food.source === 'recipe' ? food.name : food.name.split(',')[0].toLowerCase())

/** Parsed items → rows. A combined dish (rajma chawal) becomes one row per food. */
export const itemsFromParsed = (parsed: ParsedItem[], index: FoodIndex, mine: MyFood[] = []): DraftItem[] =>
  parsed.flatMap((p): DraftItem[] => {
    const typed = singularName(normalizeName(p.name))
    const hit = findFood(p.name, index, mine)
    const measured = p.unit !== null && isMeasured(p.unit)
    if (!hit) {
      // A typed weight is known even before a dish is picked.
      const grams = measured ? Math.round(p.qty * (p.unit === 'ml' ? gramsPerMl(typed) : 1)) : 0
      return [{ key: newKey(), name: typed, foodId: null, source: 'guess', qty: p.qty, unit: p.unit ?? 'serving', grams, kcal: 0, unmatched: true }]
    }
    if (hit.via === 'mine') {
      const m = hit.myFood
      // "150 g museli" against a figure kept per serving of known grams scales by weight.
      if (measured && m.grams) {
        const grams = Math.round(p.qty * (p.unit === 'ml' ? gramsPerMl(m.label) : 1))
        return [{ key: newKey(), name: m.label, foodId: `mine:${m.key}`, source: 'mine', qty: p.qty, unit: p.unit as string, grams, kcal: Math.round((m.kcalPerUnit * grams) / m.grams) }]
      }
      // A figure kept without grams (kcal only): a weight of it is scaled by its unit's default
      // grams, and either way the row says "Portion guessed".
      if (measured) {
        const grams = Math.max(1, Math.round(p.qty * (p.unit === 'ml' ? gramsPerMl(m.label) : 1)))
        const per = index.table.portions[m.unit] ?? 100
        return [{ key: newKey(), name: m.label, foodId: `mine:${m.key}`, source: 'mine', qty: p.qty, unit: p.unit as string, grams, kcal: Math.round((m.kcalPerUnit * grams) / per), portionGuessed: true }]
      }
      const row: DraftItem = { key: newKey(), name: m.label, foodId: `mine:${m.key}`, source: 'mine', qty: p.qty, unit: m.unit, grams: Math.round((m.grams ?? 0) * p.qty), kcal: Math.round(m.kcalPerUnit * p.qty) }
      return [withPortion(row, index.table.portions)]
    }
    if (hit.foods.length === 1) {
      const row = itemForFood(measured ? forWeight(hit.foods[0], index) : hit.foods[0], typed, p.qty, p.unit, index.table.portions)
      return [p.guessed ? { ...row, portionGuessed: true } : row]
    }
    // "300 g rajma chawal": the weight is shared in the ratio of the parts' usual portions.
    if (measured) {
      const usual = hit.foods.map((food) => unitGrams(food, defaultUnit(food), index.table.portions).grams)
      const sum = usual.reduce((a, b) => a + b, 0) || 1
      return hit.foods.map((food, i) => itemForFood(food, shortName(food), Math.max(1, Math.round((p.qty * usual[i]) / sum)), p.unit, index.table.portions))
    }
    // A combined dish (rajma chawal): each part takes the typed unit when it has a portion in
    // that unit, else its usual unit, flagged.
    return hit.foods.map((food) => {
      const fits = p.unit !== null && food.portions.some((portion) => portion.unit === p.unit)
      const row = itemForFood(food, shortName(food), p.qty, fits ? p.unit : null, index.table.portions)
      return p.unit && !fits ? { ...row, unitNotUsed: p.unit } : row
    })
  })

/** An item after the user changed its quantity or unit: grams follow the unit, kcal follows grams. */
export const withQty = (item: DraftItem, qty: number, unit: string, index: FoodIndex | null): DraftItem => {
  const food = item.foodId ? index?.byId.get(item.foodId) : undefined
  if (!food) {
    // An own figure or a hand-set row scales by quantity.
    const perUnit = item.qty > 0 ? item.kcal / item.qty : item.kcal
    const gramsPer = item.qty > 0 ? item.grams / item.qty : item.grams
    return { ...item, qty, unit, kcal: Math.round(perUnit * qty), grams: Math.round(gramsPer * qty) }
  }
  const { grams, guessed } = unitGrams(food, unit, index?.table.portions ?? {})
  const total = Math.max(1, Math.round(qty * grams))
  return { ...item, qty, unit, grams: total, kcal: kcalFor(food.kcal100, total), portionGuessed: guessed || undefined, portionChecked: undefined, unitNotUsed: undefined }
}

/** A new unit from the chips. Into or out of g and ml the amount is kept (1 bowl of 150 g is
 *  150 g, 150 g is 1 bowl); between counted units the quantity stays, as before. */
export const withUnit = (item: DraftItem, unit: string, index: FoodIndex | null): DraftItem => {
  if (unit === item.unit) return item
  if (!isMeasured(unit) && !isMeasured(item.unit)) return withQty(item, item.qty, unit, index)
  const food = item.foodId ? index?.byId.get(item.foodId) : undefined
  const perMl = gramsPerMl(food?.name ?? item.name)
  if (isMeasured(unit)) {
    const amount = item.grams > 0 ? Math.max(1, Math.round(unit === 'ml' ? item.grams / perMl : item.grams)) : 100
    if (food) return withQty(item, amount, unit, index)
    return { ...item, qty: amount, unit, grams: Math.round(unit === 'ml' ? amount * perMl : amount), portionGuessed: undefined, portionChecked: undefined, unitNotUsed: undefined }
  }
  const per = food ? unitGrams(food, unit, index?.table.portions ?? {}).grams : 0
  const qty = per > 0 && item.grams > 0 ? Math.max(0.5, Math.round((item.grams / per) * 2) / 2) : 1
  if (food) return withQty(item, qty, unit, index)
  return { ...item, qty, unit }
}

/** Grams typed by hand: kcal follows when the row has a table food. */
export const withGrams = (item: DraftItem, grams: number, index: FoodIndex | null): DraftItem => {
  const food = item.foodId ? index?.byId.get(item.foodId) : undefined
  // In g or ml the quantity is the amount, so it follows the grams.
  const qty = item.unit === 'g' ? grams : item.unit === 'ml' ? Math.round(grams / gramsPerMl(food?.name ?? item.name)) : item.qty
  return { ...item, grams, qty: qty > 0 ? qty : item.qty, portionGuessed: undefined, portionChecked: undefined, unitNotUsed: undefined, ...(food ? { kcal: kcalFor(food.kcal100, grams) } : {}) }
}

export const totalKcal = (items: Pick<MealItem, 'kcal'>[]): number => items.reduce((sum, i) => sum + i.kcal, 0)

/** What the server takes: the draft fields stripped. */
export const toMealItem = ({ name, foodId, source, qty, unit, grams, kcal }: DraftItem): MealItem => ({ name, foodId, source, qty, unit, grams, kcal })

/** "2 pieces", "½ plate", "1.5 plates". */
export const qtyUnit = ({ qty, unit }: Pick<MealItem, 'qty' | 'unit'>): string => {
  if (isMeasured(unit)) return `${qty} ${unit}`
  const q = qty === 0.5 ? '½' : String(qty)
  return `${q} ${qty <= 1 ? unit : unit === 'glass' ? 'glasses' : `${unit}s`}`
}

/** "2 pieces · 80 g", "½ plate · 90 g", "150 g", "150 ml · 150 g". */
export const portionLine = (item: Pick<MealItem, 'qty' | 'unit' | 'grams'>): string =>
  item.unit === 'g' ? qtyUnit(item) : `${qtyUnit(item)} · ${item.grams} g`

export const SOURCE_TAG: Record<MealItem['source'], string | null> = { usda: null, recipe: 'Recipe estimate', guess: 'Rough guess', mine: 'Your figure' }

/** Where a row's figure comes from: "USDA · Bread, chapati or roti", or the app's recipe. */
export const sourceLine = (item: Pick<DraftItem, 'source' | 'foodName'>): string | null =>
  item.source === 'usda' ? (item.foodName ? `USDA · ${item.foodName}` : 'USDA') : item.source === 'recipe' ? 'Snack n Sweat recipe' : null
