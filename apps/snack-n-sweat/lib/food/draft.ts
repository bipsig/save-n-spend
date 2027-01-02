// The meal being entered, and the body it is saved with. Before the offline queue (SNW-55) an
// offline meal waited here as a file until Save was tapped back online (design 5.5); the queue
// takes such a file over once (store/outbox.ts) and nothing writes it any more.
import * as FileSystem from 'expo-file-system/legacy'
import type { Meal, MealBody, MealParser, Slot } from '@snack-n-sweat/types'
import { makeIdempotencyKey } from '@/lib/idempotency'
import type { OutboxEntry } from '@/lib/outbox'
import { toMealItem, totalKcal, type DraftItem } from './items'

const FILE = `${FileSystem.documentDirectory}snw-meal-draft.json`

export type MealDraft = {
  clientId: string
  /** Set when editing a logged meal (PATCH), not adding one. */
  mealId?: string
  /** Logged from a usual meal: the server counts a use of it. */
  usualMealId?: string
  text: string
  slot: Slot
  eatenAt: string
  parser: MealParser
  items: DraftItem[]
}

export const newDraft = (slot: Slot, now: Date = new Date()): MealDraft => ({
  clientId: makeIdempotencyKey(), text: '', slot, eatenAt: now.toISOString(), parser: 'rules', items: [],
})

export const draftFromMeal = (meal: Meal): MealDraft => ({
  clientId: meal.clientId, mealId: meal._id, text: meal.text ?? '', slot: meal.slot, eatenAt: meal.eatenAt, parser: meal.parser,
  items: meal.items.map((item, i) => ({ ...item, key: `${meal._id}:${i}` })),
})

/** Save is allowed with at least one item, every row matched, and each within the server's caps. */
export const draftProblem = (d: Pick<MealDraft, 'items'>): string | null => {
  if (d.items.length === 0) return 'Add at least one item'
  if (d.items.some((i) => i.unmatched)) return 'Pick a dish for each row, or remove it'
  if (d.items.length > 20) return 'A meal can have up to 20 items'
  if (d.items.some((i) => i.kcal > 5000)) return 'An item can be at most 5,000 kcal'
  // The server takes 1 g at least, so a row without grams is never saved or queued offline.
  const weightless = d.items.find((i) => !(i.grams >= 1))
  if (weightless) return `Type the grams for ${weightless.name}`
  if (d.items.some((i) => i.grams > 5000)) return 'An item can be at most 5,000 g'
  if (totalKcal(d.items) > 10000) return 'A meal can be at most 10,000 kcal'
  return null
}

export const mealBody = (d: MealDraft): MealBody => ({
  clientId: d.clientId,
  eatenAt: d.eatenAt,
  slot: d.slot,
  text: d.text.trim() ? d.text.trim().slice(0, 300) : null,
  parser: d.parser,
  items: d.items.map(toMealItem),
  ...(d.usualMealId && !d.mealId ? { usualMealId: d.usualMealId } : {}),
})

export const readDraft = async (): Promise<MealDraft | null> => {
  try {
    if (!(await FileSystem.getInfoAsync(FILE)).exists) return null
    return JSON.parse(await FileSystem.readAsStringAsync(FILE)) as MealDraft
  }
  catch {
    return null
  }
}

/** A draft file left by 0.1.x becomes one queued meal, with its clientId, so a save that did
 *  reach the server is never logged twice. Only a new meal that was read and could be saved. */
export const entryFromDraft = (d: MealDraft | null): Extract<OutboxEntry, { kind: 'meal' }> | null => {
  if (!d || d.mealId || typeof d.clientId !== 'string' || !Array.isArray(d.items) || draftProblem(d)) return null
  return { kind: 'meal', body: mealBody(d) }
}

export const clearDraft = async (): Promise<void> => {
  await FileSystem.deleteAsync(FILE, { idempotent: true }).catch(() => {})
}
