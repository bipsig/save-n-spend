// Recent meals in Add a meal (SNW-70, design 5): the last few distinct meals of the Food tab's
// seven days as rows; a tap fills the draft to check and save, as a usual meal chip does. Pure.
import type { Meal, MealParser, UsualMeal } from '@snack-n-sweat/types'
import { addDays } from '@/lib/days'
import { groupDigits } from '@/lib/format/health'
import { makeIdempotencyKey } from '@/lib/idempotency'
import { itemsLine, SLOT_LABEL } from '@/lib/today'
import type { MealDraft } from './draft'
import { mealSignature } from './signature'

export const MAX_RECENT = 3

/** The Food tab's read (`app/(app)/(tabs)/food.tsx`), character for character, so both screens
 *  share one request and one saved copy. */
export const recentMealsPath = (today: string): string => `/meals?from=${addDays(today, -6)}&to=${today}&limit=100`

/** Newest first, one per signature, leaving out any that a usual meal chip already offers and
 *  any `hidden` (a delete in its undo window). */
export const recentMeals = (meals: Meal[], usuals: Pick<UsualMeal, 'items'>[], hidden: (meal: Meal) => boolean = () => false): Meal[] => {
  const seen = new Set(usuals.map((u) => mealSignature(u.items)))
  const out: Meal[] = []
  for (const meal of [...meals].sort((a, b) => b.eatenAt.localeCompare(a.eatenAt))) {
    if (out.length >= MAX_RECENT) break
    const signature = mealSignature(meal.items)
    if (meal.items.length === 0 || hidden(meal) || seen.has(signature)) continue
    seen.add(signature)
    out.push(meal)
  }
  return out
}

const shortDay = (day: string): string => {
  const date = new Date(`${day}T12:00:00Z`)
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
  const rest = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `${weekday} ${rest}`
}

/** "today", "yesterday", "Wed 23 Dec". */
export const recentDay = (day: string, today: string): string =>
  day === today ? 'today' : day === addDays(today, -1) ? 'yesterday' : shortDay(day)

/** "Breakfast · yesterday" under the item line. */
export const recentWhen = (meal: Pick<Meal, 'slot' | 'day'>, today: string): string => `${SLOT_LABEL[meal.slot]} · ${recentDay(meal.day, today)}`

/** What VoiceOver reads for the row; the kcal goes when it is masked. */
export const recentLabel = (meal: Pick<Meal, 'slot' | 'day' | 'items' | 'kcal'>, today: string, masked: boolean): string =>
  `${itemsLine(meal)}. ${SLOT_LABEL[meal.slot]}, ${recentDay(meal.day, today)}.${masked ? '' : ` About ${groupDigits(meal.kcal)} kilocalories.`}`

/** A repeat is a new meal: the items with fresh keys, the original text and parser, a new
 *  clientId, eaten now, and the draft's own slot (from the time of day), never the old one's. */
export const draftWithRecent = (draft: MealDraft, meal: Meal, now: Date = new Date()): MealDraft => {
  const stamp = now.getTime().toString(36)
  // A meal that came from a usual meal no longer matches one (or it wouldn't be listed), so
  // there's no usual meal to count a use of.
  const parser: MealParser = meal.parser === 'usual' ? 'picker' : meal.parser
  return {
    clientId: makeIdempotencyKey(),
    text: meal.text ?? '',
    slot: draft.slot,
    eatenAt: now.toISOString(),
    parser,
    items: meal.items.map((item, i) => ({ ...item, key: `${meal._id}:${i}:${stamp}` })),
  }
}
