// Usual meals and own figures (design 2.4, mockup 03): a saved meal as a one-tap chip, and a
// hand-corrected kcal kept as the person's own figure for that dish. Pure, so it's tested.
import { normalizeName } from '@/lib/api/data/findFood'
import type { MealItem, MyFoodBody, OwnNutrients, UsualMeal } from '@snack-n-sweat/types'
import { groupDigits } from '@/lib/format/health'
import { isMeasured, type DraftItem } from './items'
import type { MealDraft } from './draft'

/** The server's cap on a usual meal's name. */
export const MAX_USUAL_NAME = 60

/** The name a new usual meal is offered: its items in one line, first letter up, cut to fit. */
export const usualNameFor = (items: Pick<MealItem, 'name'>[]): string => {
  const line = items.map((i) => i.name).join(', ')
  const name = line ? line[0].toUpperCase() + line.slice(1) : ''
  return name.length <= MAX_USUAL_NAME ? name : `${name.slice(0, MAX_USUAL_NAME - 1).trimEnd()}…`
}

/** "Office lunch · 640 kcal"; masked keeps the name. */
export const usualChipLabel = (u: Pick<UsualMeal, 'name' | 'kcal'>, masked: boolean): string =>
  `${u.name} · ${masked ? '•••' : groupDigits(u.kcal)} kcal`

/** A usual meal as the draft on the entry screen: its items, ready to check and save. */
export const draftWithUsual = (draft: MealDraft, usual: UsualMeal): MealDraft => ({
  ...draft,
  // The meal is the usual one's items, so any half-typed text isn't saved with it.
  text: '',
  parser: 'usual',
  usualMealId: usual._id,
  items: usual.items.map((item, i) => ({ ...item, key: `${usual._id}:${i}:${Date.now().toString(36)}` })),
})

/** The key snw-api files an own figure under (its myFoodKey rule), or null for a name with none. */
export const ownFigureKey = (name: string): string | null => {
  const key = normalizeName(name).slice(0, 80).trim()
  return /^[a-z0-9][a-z0-9 -]{0,79}$/.test(key) ? key : null
}

/** What "Use this next time" saves: the row's kcal and grams for one of its unit, and the
 *  nutrients typed for it, if any (already per unit). Sent whole: none typed clears saved ones. */
export const ownFigureBody = (item: Pick<DraftItem, 'name' | 'qty' | 'unit' | 'grams' | 'kcal' | 'portionGuessed'>, nutrientsPerUnit: OwnNutrients | null = null): MyFoodBody => {
  // A weight or volume is kept as one serving of that many grams: whole kcal per gram would
  // round 3.7 to 4. Reading "200 g" of it later scales by the grams.
  if (isMeasured(item.unit)) return { label: item.name, unit: 'serving', grams: item.grams > 0 ? item.grams : null, kcalPerUnit: item.kcal, nutrientsPerUnit }
  const qty = item.qty > 0 ? item.qty : 1
  return {
    label: item.name,
    unit: item.unit,
    // Guessed grams aren't kept as if typed: the figure is kcal only until grams are typed.
    grams: item.grams > 0 && !item.portionGuessed ? Math.round(item.grams / qty) : null,
    kcalPerUnit: Math.round(item.kcal / qty),
    nutrientsPerUnit,
  }
}

/** "140 kcal a piece, only for you." under the switch. */
export const ownFigureLine = (item: Pick<DraftItem, 'name' | 'qty' | 'unit' | 'grams' | 'kcal'>, masked: boolean): string => {
  const { kcalPerUnit } = ownFigureBody(item)
  const per = isMeasured(item.unit) ? `for ${item.grams} g` : `a ${item.unit}`
  return `${masked ? '•••' : groupDigits(kcalPerUnit)} kcal ${per}, only for you. Reading "${item.name}" uses it from now on.`
}

/** The row once its figure is the person's own. */
export const asOwnFigure = (item: DraftItem, key: string): DraftItem => ({
  ...item, source: 'mine', foodId: `mine:${key}`, portionChecked: undefined, unitNotUsed: undefined,
})

/** The rows once the own figure is saved: only `item` is tagged, and only if it hasn't been
 *  edited or removed since Done was tapped (edits replace the row object). */
export const withOwnFigure = (items: DraftItem[], item: DraftItem, key: string): DraftItem[] =>
  items.map((i) => (i === item ? asOwnFigure(i, key) : i))

/** Whether the sheet offers "Use this for … next time": once kcal is typed by hand (any row), or
 *  once grams are typed for an own figure whose grams were a guess, so the figure stops guessing. */
export const offersOwnFigure = (
  before: Pick<DraftItem, 'kcal' | 'source' | 'portionGuessed'>,
  after: Pick<DraftItem, 'name' | 'kcal' | 'portionGuessed'>,
  typed: { kcal: boolean; grams: boolean },
): boolean =>
  after.kcal > 0 && ownFigureKey(after.name) !== null
  && ((typed.kcal && after.kcal !== before.kcal) || (typed.grams && before.source === 'mine' && !!before.portionGuessed && !after.portionGuessed))
