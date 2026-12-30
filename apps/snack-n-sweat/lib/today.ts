// What Today shows, worked out from GET /day. Pure, so it's tested under node; the screen only
// lays it out. Times and dates are cut in the account's zone, never the phone's.
import type { DayReply, Meal, Slot, User, Workout } from '@snack-n-sweat/types'
import { fab, spacing } from '../theme/spacing'

// A padded Card's content on Today ends 39 pt in from the screen's right edge: the scaffold's
// 20 pt margin, the card's 1 pt border and 18 pt padding.
const CARD_CONTENT_INSET = 20 + 1 + 18

/** Right margin that keeps a card's tappable parts left of the floating +, wherever the list is
 * scrolled: under it, a tap would open Add a meal instead. */
export const FAB_GUTTER = fab.right + fab.size - CARD_CONTENT_INSET + spacing.sm

export const SLOTS: Slot[] = ['breakfast', 'lunch', 'dinner', 'snack']

export const SLOT_LABEL: Record<Slot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }

/** How far round the ring goes: 0 to 1, or null when there's no target to measure against. */
export const ringShare = (eaten: number, target: number | null): number | null =>
  target && target > 0 ? Math.min(1, Math.max(0, eaten / target)) : null

/** "Poha, chai" — the item names in one line, first letter up. */
export const itemsLine = (meal: Pick<Meal, 'items'>): string => {
  const names = meal.items.map((i) => i.name)
  const line = names.join(', ')
  return line ? line[0].toUpperCase() + line.slice(1) : ''
}

/** "8:40 am" in the account's zone. */
export const timeIn = (iso: string, timeZone: string): string =>
  new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).replace(/\s?AM$/, ' am').replace(/\s?PM$/, ' pm')

/** "Monday, 28 Dec" for a `YYYY-MM-DD` day. Built at noon UTC so no zone can move it a day. */
export const dayHeading = (day: string): string => {
  const date = new Date(`${day}T12:00:00Z`)
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
  const rest = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `${weekday}, ${rest}`
}

/** Meals in slot order, then by time; the order Today lists them. */
export const mealsInOrder = (meals: Meal[]): Meal[] =>
  [...meals].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.eatenAt.localeCompare(b.eatenAt))

/** The water tile's bars: one per glass of the goal (8 when there's none), the first `glasses` filled. */
export const waterBars = (glasses: number, goal: number | null): boolean[] => {
  const total = Math.max(goal ?? 8, 1)
  return Array.from({ length: Math.min(total, 20) }, (_, i) => i < glasses)
}

/** "glass" or "glasses" after the water count: "1 glass", "6 of 8 glasses", "1 of 1 glass". */
export const glassesWord = (glasses: number, goal: number | null): string => ((goal ?? glasses) === 1 ? 'glass' : 'glasses')

/** The note cards between the tiles and Meals today, in the order they stack. */
export type NoteCard = 'weekly' | 'getStarted' | 'highlights'
export type StackItem = 'failed' | NoteCard

/** Most note cards at once, so Meals today's first row stays above the fold. */
export const MAX_NOTES = 2

/** What Today stacks, top to bottom: the "didn't sync" row (a problem, not a note, so never
 *  capped), then at most two notes: the weekly review on its week, Get started, highlights. Each
 *  feature only says whether its card qualifies; the order lives here. */
export const noteStack = (show: { failed: boolean; weekly: boolean; getStarted: boolean; highlights: boolean }): StackItem[] => {
  const notes = (['weekly', 'getStarted', 'highlights'] as const).filter((k) => show[k]).slice(0, MAX_NOTES)
  return show.failed ? ['failed', ...notes] : notes
}

/** The /day reply Today shows: one of `today`, or the server's own answer of another day once it
 *  was read again. The app open across midnight still holds yesterday's, and its meals must not
 *  show under Meals today (SNW-73); a saved copy of another day never shows. Water checks the day
 *  again before it writes (SNW-78). */
export const replyOfToday = <R extends Pick<DayReply, 'date'>>(
  reply: R | undefined,
  today: string,
  served: { fromCache: boolean; readAgain: boolean } = { fromCache: true, readAgain: false },
): R | undefined =>
  // The server cuts the day in the account's zone, so its answer read again after this phone's
  // day began is the account's today, even when this phone's zone or clock says otherwise.
  reply && (reply.date === today || (served.readAgain && !served.fromCache)) ? reply : undefined

/** The account's today: the day of the /day reply Today shows, else this phone's day. */
export const accountToday = (served: Pick<DayReply, 'date'> | undefined, phoneToday: string): string => served?.date ?? phoneToday

/** When Today asked /day again for a reply of another day: on which of this phone's days, and the
 *  answer's fetchedAt then. */
export type Reread = { today: string; after: number }

/** Whether the answer on hand came after Today's reread of this same day. */
export const isReread = (reread: Reread | null, today: string, fetchedAt: number | null): boolean =>
  !!reread && reread.today === today && fetchedAt !== null && fetchedAt > reread.after

/** What a fresh GET /me changes in the session's user: the zone and the first day, when the
 *  server's differ (set on another phone, a restore). Null when nothing does. */
export const meChanges = (session: Pick<User, 'timeZone' | 'firstDay'>, me: Pick<User, 'timeZone' | 'firstDay'>): Partial<Pick<User, 'timeZone' | 'firstDay'>> | null => {
  const out: Partial<Pick<User, 'timeZone' | 'firstDay'>> = {}
  if (me.timeZone !== session.timeZone) out.timeZone = me.timeZone
  if (me.firstDay !== undefined && me.firstDay !== session.firstDay) out.firstDay = me.firstDay
  return Object.keys(out).length ? out : null
}

/** A water tap on a day that has just ended. */
export const NEW_DAY_WATER = 'A new day has started. Tap again once Today has loaded.'

export const isEmptyDay = (day: Pick<DayReply, 'meals' | 'workouts'>): boolean => day.meals.length === 0 && day.workouts.today === 0

/** Today's figures with the entries in their undo window taken out, so the totals drop the
 *  moment a delete is tapped and match /day once it lands. `workouts` are today's. */
export const withoutPending = <W extends Pick<Workout, '_id' | 'kcalBurned'>>(
  day: Pick<DayReply, 'kcal' | 'burned' | 'meals' | 'workouts'>,
  workouts: W[],
  pending: Set<string>,
) => {
  const gone = day.meals.filter((m) => pending.has(`meal:${m._id}`))
  const goneWorkouts = workouts.filter((w) => pending.has(`workout:${w._id}`))
  const burnedGone = goneWorkouts.filter((w) => w.kcalBurned !== null)
  return {
    meals: day.meals.filter((m) => !pending.has(`meal:${m._id}`)),
    workouts: workouts.filter((w) => !pending.has(`workout:${w._id}`)),
    eaten: day.kcal.eaten - totalOf(gone),
    burned: { kcal: day.burned.kcal - burnedGone.reduce((s, w) => s + (w.kcalBurned ?? 0), 0), workouts: day.burned.workouts - burnedGone.length },
    week: day.workouts.week - goneWorkouts.length,
  }
}

const totalOf = (meals: Pick<Meal, 'kcal'>[]) => meals.reduce((s, m) => s + m.kcal, 0)
