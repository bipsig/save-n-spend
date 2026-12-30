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
  /** A combined dish's part has no portion in the unit typed ("plate"): the row uses the
   *  food's usual unit and says so, so the meal doesn't quietly save smaller than typed. */
  unitNotUsed?: string
  /** The table food's own name, shown under the row ("USDA · Bread, chapati or roti"). */
  foodName?: string
}

let next = 0
const newKey = () => `i${Date.now().toString(36)}${(next++).toString(36)}`

export const kcalFor = (kcal100: number, grams: number): number => Math.round((kcal100 * grams) / 100)

/** Grams for one unit of a food: its own portion, else the table's unit default (guessed). */
export const unitGrams = (food: Food, unit: string, defaults: Record<string, number>): { grams: number; guessed: boolean } => {
  const own = food.portions.find((p) => p.unit === unit)
  if (own) return { grams: own.grams, guessed: false }
  return { grams: defaults[unit] ?? 100, guessed: true }
}

/** The units the app offers, in the order it prefers them when the text named none. */
export const APP_UNITS = ['piece', 'katori', 'bowl', 'plate', 'cup', 'glass', 'slice', 'spoon', 'serving']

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
    if (!hit) return [{ key: newKey(), name: typed, foodId: null, source: 'guess', qty: p.qty, unit: p.unit ?? 'serving', grams: 0, kcal: 0, unmatched: true }]
    if (hit.via === 'mine') {
      const m = hit.myFood
      return [{ key: newKey(), name: m.label, foodId: `mine:${m.key}`, source: 'mine', qty: p.qty, unit: m.unit, grams: Math.round((m.grams ?? 0) * p.qty), kcal: Math.round(m.kcalPerUnit * p.qty) }]
    }
    if (hit.foods.length === 1) return [itemForFood(hit.foods[0], typed, p.qty, p.unit, index.table.portions)]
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
  return { ...item, qty, unit, grams: total, kcal: kcalFor(food.kcal100, total), portionGuessed: guessed || undefined, unitNotUsed: undefined }
}

/** Grams typed by hand: kcal follows when the row has a table food. */
export const withGrams = (item: DraftItem, grams: number, index: FoodIndex | null): DraftItem => {
  const food = item.foodId ? index?.byId.get(item.foodId) : undefined
  return { ...item, grams, portionGuessed: undefined, unitNotUsed: undefined, ...(food ? { kcal: kcalFor(food.kcal100, grams) } : {}) }
}

export const totalKcal = (items: Pick<MealItem, 'kcal'>[]): number => items.reduce((sum, i) => sum + i.kcal, 0)

/** What the server takes: the draft fields stripped. */
export const toMealItem = ({ name, foodId, source, qty, unit, grams, kcal }: DraftItem): MealItem => ({ name, foodId, source, qty, unit, grams, kcal })

/** "2 pieces", "½ plate", "1.5 plates". */
export const qtyUnit = ({ qty, unit }: Pick<MealItem, 'qty' | 'unit'>): string => {
  const q = qty === 0.5 ? '½' : String(qty)
  return `${q} ${qty <= 1 ? unit : unit === 'glass' ? 'glasses' : `${unit}s`}`
}

/** "2 pieces · 80 g", "½ plate · 90 g". */
export const portionLine = (item: Pick<MealItem, 'qty' | 'unit' | 'grams'>): string => `${qtyUnit(item)} · ${item.grams} g`

export const SOURCE_TAG: Record<MealItem['source'], string | null> = { usda: null, recipe: 'Recipe estimate', guess: 'Rough guess', mine: 'Your figure' }

/** Where a row's figure comes from: "USDA · Bread, chapati or roti", or the app's recipe. */
export const sourceLine = (item: Pick<DraftItem, 'source' | 'foodName'>): string | null =>
  item.source === 'usda' ? (item.foodName ? `USDA · ${item.foodName}` : 'USDA') : item.source === 'recipe' ? 'Snack n Sweat recipe' : null
