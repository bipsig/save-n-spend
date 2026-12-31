// What the nutrient screens show (SNW-67 design 8, 9), worked out from the server's figures.
// Pure, so it's tested under node. The figures themselves are the server's; the phone's own math
// (lib/food/nutrients.ts) only previews a meal not saved yet. Not known is never 0: a sum over a
// part that isn't known reads "at least", and nothing known reads "Not tracked".
import type { DayNutrients, Meal, MealItem, MealItemBody, MealNutrients, MyFood, NutrientKey, NutrientMiss, Nutrients, NutrientUntracked } from '@snack-n-sweat/types'
import type { FoodIndex } from '@/lib/api/data/findFood'
import { dayNutrients, itemNutrients, mealNutrients, savedNutrients } from '@/lib/food/nutrients'
import { HIDDEN_LABEL, nutrientGapText, nutrientOfText, nutrientSpoken, nutrientText, type GapContext } from '@/lib/format/health'
import { ALWAYS_SHOWN, DEFAULT_KIND, midName, NUTRIENT, NUTRIENT_KEYS } from './list'

export type Figure = { state: 'known' | 'atLeast' | 'none'; value: number }

/** A nutrient's figure in a sum: known, "at least" when some of it isn't known, or not tracked. */
export const figureOf = (n: Nutrients, miss: NutrientMiss, key: NutrientKey): Figure => {
  const value = n[key]
  if (value === undefined) return { state: 'none', value: 0 }
  return { state: miss[key] ? 'atLeast' : 'known', value }
}

/** "32.4 g", "at least 28 g", "Not tracked"; masked "•• g". */
export const figureText = (f: Figure, key: NutrientKey, masked: boolean): string =>
  f.state === 'none' ? 'Not tracked' : nutrientText(f.value, NUTRIENT[key], masked, f.state === 'atLeast')

/** Today's rows: protein, carbs and fat, then any nutrient with a target, Main first, at most 6 (Q8). */
export const todayKeys = (targets: Nutrients): NutrientKey[] =>
  [...ALWAYS_SHOWN, ...NUTRIENT_KEYS.filter((k) => !ALWAYS_SHOWN.includes(k) && targets[k] !== undefined)].slice(0, 6)

/** A target's bar, 0 to 1: the same colour under and over the target, and empty while masked. */
export const barShare = (value: number, target: number, masked: boolean): number =>
  masked || target <= 0 ? 0 : Math.min(1, Math.max(0, value / target))

/** One nutrient's row: "62 of 120 g" over "58 g left" (a Limit today), "18 g to go" or "Reached"
 *  (a Reach), or "9 g under your target" on a finished day, with a bar when there's a target,
 *  else the figure alone. Not tracked has no bar, so nothing reads as an empty 0. The bar is the
 *  same for both kinds (SNW-113 Q6). `ctx` defaults to the nutrient's own kind, today. */
export const nutrientRow = (key: NutrientKey, n: Nutrients, miss: NutrientMiss, target: number | undefined, masked: boolean, ctx: GapContext = { kind: DEFAULT_KIND[key], finished: false }) => {
  const info = NUTRIENT[key]
  const f = figureOf(n, miss, key)
  const atLeast = f.state === 'atLeast'
  const spoken = f.state === 'none' ? 'not tracked' : nutrientSpoken(f.value, info, masked, atLeast)
  if (target === undefined || f.state === 'none') {
    return { name: info.name, value: figureText(f, key, masked), left: null, bar: null, label: `${info.name}, ${spoken}` }
  }
  const left = nutrientGapText(target - f.value, info, masked, atLeast, ctx)
  // A Limit today reads as it always has; the new lines are spoken in words.
  const spokenGap = ctx.kind === 'limit' && !ctx.finished ? left : nutrientGapText(target - f.value, info, false, atLeast, ctx, true)
  const of = `of ${nutrientSpoken(target, info, false)}${ctx.kind === 'reach' ? ' to reach' : ''}`
  return {
    name: info.name,
    value: nutrientOfText(f.value, target, info, masked, atLeast),
    left,
    bar: barShare(f.value, target, masked),
    label: masked ? `${info.name}, ${HIDDEN_LABEL}` : `${info.name}, ${spoken}, ${of}, ${spokenGap}`,
  }
}

export type MealTracking = 'tracked' | 'partly' | 'untracked'

/** A meal saved before nutrients, or whose items all lack them, is not tracked; one with a gap
 *  in any nutrient is partly tracked. */
export const mealTracking = (m: Pick<Meal, 'nutrients' | 'items'>): MealTracking => {
  const saved = savedNutrients(m)
  if (!saved || Object.keys(saved.n).length === 0) return 'untracked'
  return Object.values(saved.miss).some((c) => c > 0) ? 'partly' : 'tracked'
}

const meals = (n: number) => `${n} ${n === 1 ? 'meal' : 'meals'}`
const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

/** Under a day's figures: "1 meal not tracked · 1 meal partly tracked", or null when every meal is. */
export const dayTrackingLine = (list: Pick<Meal, 'nutrients' | 'items'>[]): string | null => {
  const states = list.map(mealTracking)
  const none = states.filter((s) => s === 'untracked').length
  const partly = states.filter((s) => s === 'partly').length
  const parts = [none && `${meals(none)} not tracked`, partly && `${meals(partly)} partly tracked`].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** Under a nutrient's row on a day: "Not known for 1 meal". */
export const dayMissLine = (miss: NutrientMiss, key: NutrientKey): string | null => (miss[key] ? `Not known for ${meals(miss[key] as number)}` : null)

/** Whether the phone's table can preview nutrients: v2 or later, its `n` in this app's order. */
export const previewable = (index: FoodIndex | null): index is FoodIndex =>
  !!index && index.table.version >= 2 && JSON.stringify(index.table.nutrients?.map((x) => x.key)) === JSON.stringify(NUTRIENT_KEYS)

/** A meal's items as the server will work them out, from the phone's table and the user's own
 *  figures. Null without a v2 table, so nothing is shown in place of a figure the phone can't
 *  work out. */
export const previewMeal = (list: MealItemBody[], index: FoodIndex | null, mine: readonly MyFood[] = []): { items: MealItem[]; nutrients: MealNutrients } | null => {
  if (!previewable(index)) return null
  const own = new Map(mine.map((f) => [f.key, f]))
  const per = list.map((i) => itemNutrients(i, (id) => index.byId.get(id), (key) => own.get(key)))
  return { items: list.map((i, k) => ({ ...i, nutrients: per[k] })), nutrients: mealNutrients(per) }
}

/** A queued meal with the phone's preview in it; unchanged (not tracked) without a v2 table. */
export const withPreview = (meal: Meal, index: FoodIndex | null, mine: readonly MyFood[] = []): Meal => {
  const p = previewMeal(meal.items, index, mine)
  return p ? { ...meal, items: p.items, nutrients: p.nutrients } : meal
}

/** The day's figures as shown: the server's while the meals are the ones it summed, else the same
 *  fold over the meals shown (a delete in its undo window gone, queued meals with their preview).
 *  Null from a server before nutrients. */
export const shownDay = (served: DayNutrients | undefined, servedMeals: Pick<Meal, '_id'>[], shown: Meal[]): Omit<DayNutrients, 'targets'> | null => {
  if (!served) return null
  const same = shown.length === servedMeals.length && shown.every((m, i) => m._id === servedMeals[i]._id)
  return same ? served : dayNutrients(shown)
}

const bodyOf = ({ name, foodId, source, qty, unit, grams, kcal }: MealItemBody) => ({ name, foodId, source, qty, unit, grams, kcal })

/** Whether the items on the entry screen are still the saved meal's, so its saved figures apply. */
export const sameItems = (a: MealItemBody[], b: MealItemBody[]): boolean =>
  a.length === b.length && a.every((x, i) => JSON.stringify(bodyOf(x)) === JSON.stringify(bodyOf(b[i])))

/** The line under a meal's total: "32.4 g protein · 78 g carbs · 18.2 g fat", "At least" before it
 *  when any of the three has a part not known. Null when none of them is known. */
export const mealLine = (m: MealNutrients, masked: boolean): string | null => {
  const shown = ALWAYS_SHOWN.filter((k) => m.n[k] !== undefined)
  if (shown.length === 0) return null
  const partial = ALWAYS_SHOWN.some((k) => m.miss[k])
  const line = shown.map((k) => `${nutrientText(m.n[k] as number, NUTRIENT[k], masked)} ${midName(NUTRIENT[k])}`).join(' · ')
  return partial ? `At least ${line}` : line
}

const untrackedOf = (i: Pick<MealItem, 'nutrients'>): NutrientUntracked | null => i.nutrients?.untracked ?? null

/** "1 item not tracked", or null. */
export const untrackedLine = (list: Pick<MealItem, 'nutrients'>[]): string | null => {
  const k = list.filter(untrackedOf).length
  return k ? `${items(k)} not tracked` : null
}

/** In place of the meal line when no item has a figure. */
export const noFiguresLine = (count: number): string => `Nutrients not tracked for ${count === 1 ? 'this item' : 'these items'}`

/** What Day nutrients reads. Today goes through GET /day, the reply Today keeps fresh, so offline
 *  both screens show the same saved copy. A saved /day from an earlier day, or none at all, falls
 *  back to the dated read. */
export const dayReads = (date: string, today: string, todays: { data?: { date: string }; error: string | null }) => {
  if (date !== today) return { today: null, dated: `/day?date=${date}` }
  const fallback = todays.data ? todays.data.date !== date : todays.error !== null
  return { today: '/day', dated: fallback ? `/day?date=${date}` : null }
}

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** Why one item has no nutrients, in a sentence for the note under the total. */
export const untrackedReason = (i: Pick<MealItem, 'name' | 'source' | 'nutrients'>): string | null => {
  const why = untrackedOf(i)
  const name = capital(i.name)
  if (why === 'guess') return `${name} is a rough guess, so it has calories but no nutrients. Pick the dish from the list to track them.`
  if (why === 'edited') return `${name}'s calories were typed by hand, so its nutrients aren't worked out.`
  if (why === 'noFigures') return i.source === 'mine' ? `Your figure for ${i.name} has calories only.` : `${name} has no nutrient figures.`
  return null
}

/** The short reason on the All nutrients sheet's list of untracked items. */
export const UNTRACKED_TAG: Record<NutrientUntracked, string> = {
  guess: 'Rough guess: no nutrients',
  edited: 'Calories typed by hand',
  noFigures: 'No nutrient figures',
}

/** One nutrient in a meal: the items that gave it, most first, and the tracked items without it. */
export const itemsFor = <I extends Pick<MealItem, 'name' | 'nutrients'>>(list: I[], key: NutrientKey) => {
  const gave: { item: I; value: number }[] = []
  const without: I[] = []
  for (const item of list) {
    if (untrackedOf(item)) continue
    const v = item.nutrients?.n?.[key]
    if (v === undefined) without.push(item)
    else gave.push({ item, value: v })
  }
  return { gave: gave.sort((a, b) => b.value - a.value), without }
}

/** Under a nutrient on a meal's list: "Dal makhani has no sugars figure", "2 items have no …". */
export const mealMissLine = (list: Pick<MealItem, 'name' | 'nutrients'>[], key: NutrientKey): string | null => {
  const { without } = itemsFor(list, key)
  const what = midName(NUTRIENT[key])
  if (without.length === 1) return `${capital(without[0].name)} has no ${what} figure`
  return without.length ? `${items(without.length)} have no ${what} figure` : null
}

/** Text this big stacks a row: the name, then the figure under it, the bar full width (design 9.5).
 *  The size Add a meal's recent list stacks at too. */
export const STACK_AT = 1.5
export const stacks = (fontScale: number): boolean => fontScale >= STACK_AT
