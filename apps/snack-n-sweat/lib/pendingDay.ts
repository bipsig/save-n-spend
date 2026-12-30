// What Today and Food show while entries wait to sync (SNW-55, rulings Q14 and Q15): the queued
// meals and workouts as rows of their own, the ring with the waiting meals added, and the queued
// weight and water in place of the server's. Pure, so it's tested under node.
import type { DayReply, Meal, MealItem, MyExercise, Workout } from '@snack-n-sweat/types'
import { normalizeName } from './api/data/findFood'
import { addDays, mondayOf, todayIn } from './days'
import { healthText } from './format/health'
import type { OutboxItem } from './outbox'
import { SLOT_LABEL, itemsLine, timeIn, withoutPending } from './today'
import { KINDS, SPORTS } from './workout/burned'
import { exercisesOfBody, exercisesWord } from './workout/exercises'

/** A queued meal or workout drawn as a row: its `_id` starts with this. */
export const PENDING_PREFIX = 'pending:'
export const isPending = (row: { _id: string }): boolean => row._id.startsWith(PENDING_PREFIX)

const kcalOf = (items: MealItem[]): number => items.reduce((s, i) => s + i.kcal, 0)

/** The day an instant falls on in the account's zone, as the server will cut it. */
const dayOf = (iso: string, timeZone: string): string => todayIn(timeZone, new Date(iso))

/** The day a waiting entry will land on. */
export const itemDay = (item: OutboxItem, timeZone: string): string => {
  switch (item.kind) {
    case 'meal': return dayOf(item.body.eatenAt, timeZone)
    case 'workout': return dayOf(item.body.at, timeZone)
    default: return item.day
  }
}

const waiting = (items: OutboxItem[]) => items.filter((i) => i.status === 'queued')

/** Queued meals as rows, oldest first. One the server already lists (sent, the queue not yet
 *  told) is left out, so it never shows twice. */
export const pendingMeals = (items: OutboxItem[], timeZone: string, served: { clientId: string }[] = []): Meal[] => {
  const known = new Set(served.map((m) => m.clientId))
  return waiting(items).flatMap((i) => {
    if (i.kind !== 'meal' || known.has(i.body.clientId)) return []
    const b = i.body
    const at = new Date(i.createdAt).toISOString()
    return [{
      _id: `${PENDING_PREFIX}${b.clientId}`, day: dayOf(b.eatenAt, timeZone), eatenAt: b.eatenAt, slot: b.slot, text: b.text ?? null, parser: b.parser,
      items: b.items, kcal: kcalOf(b.items), clientId: b.clientId, createdAt: at, updatedAt: at,
    }]
  })
}

/** Queued workouts as rows, with the exercises in their body. No estimate yet: the server works it out from the weight it holds. */
export const pendingWorkouts = (items: OutboxItem[], timeZone: string, served: { clientId: string }[] = []): Workout[] => {
  const known = new Set(served.map((w) => w.clientId))
  return waiting(items).flatMap((i) => {
    if (i.kind !== 'workout' || known.has(i.body.clientId)) return []
    const b = i.body
    const at = new Date(i.createdAt).toISOString()
    return [{
      _id: `${PENDING_PREFIX}${b.clientId}`, day: dayOf(b.at, timeZone), at: b.at, kind: b.kind, sport: b.sport ?? null, minutes: b.minutes, effort: b.effort,
      note: b.note ?? null, activityCode: null, met10: null, weightGUsed: null, weightDayUsed: null, kcalBurned: null, clientId: b.clientId, exercises: exercisesOfBody(b.exercises), createdAt: at, updatedAt: at,
    }]
  })
}

type Shown = Pick<DayReply, 'date' | 'kcal' | 'meals' | 'workouts' | 'weight' | 'water'>

/** Today's figures with the queue in them. `workouts` are the day's served workouts. */
export const withQueued = <D extends Shown>(day: D, workouts: Workout[], items: OutboxItem[], timeZone: string) => {
  const meals = pendingMeals(items, timeZone, day.meals).filter((m) => m.day === day.date)
  const allWorkouts = pendingWorkouts(items, timeZone, workouts)
  const monday = mondayOf(day.date)
  const thisWeek = allWorkouts.filter((w) => w.day >= monday && w.day <= addDays(monday, 6))
  const queuedFor = (kind: 'weight' | 'water') => waiting(items).filter((i) => i.kind === kind && i.day <= day.date)
  const water = waiting(items).find((i) => i.kind === 'water' && i.day === day.date)
  // The newest queued weight on or before the day, when it's newer than the server's latest.
  const weight = queuedFor('weight').sort((a, b) => (a.kind === 'weight' && b.kind === 'weight' ? b.day.localeCompare(a.day) : 0))[0]
  const weightWins = weight?.kind === 'weight' && (day.weight.day === null || weight.day >= day.weight.day)
  return {
    pendingMeals: meals,
    pendingWorkouts: allWorkouts.filter((w) => w.day === day.date),
    /** "Includes 1 entry waiting to sync" under the ring. */
    waitingInRing: meals.length,
    eaten: day.kcal.eaten + meals.reduce((s, m) => s + m.kcal, 0),
    week: day.workouts.week + thisWeek.length,
    waterGlasses: water?.kind === 'water' ? water.body.glasses : day.water.glasses,
    weight: weightWins && weight.kind === 'weight'
      ? {
          latestG: weight.body.weightG,
          day: weight.day,
          // The 30-day change compares with the same earlier entry, so only the latest moves.
          change30dG: day.weight.change30dG === null || day.weight.latestG === null ? null : day.weight.change30dG + weight.body.weightG - day.weight.latestG,
        }
      : day.weight,
  }
}

/** The week's workouts as Today's tile counts them: those in their undo window out, queued ones
 *  in. `workouts` are the day's served workouts. */
export const weekShown = (day: Shown & Pick<DayReply, 'burned'>, workouts: Workout[], pending: Set<string>, items: OutboxItem[], timeZone: string): number => {
  const shown = withoutPending(day, workouts, pending)
  return withQueued({ ...day, workouts: { ...day.workouts, week: shown.week } }, shown.workouts, items, timeZone).week
}

/** Your own exercises with the new ones in queued workouts (failed ones too) after them, by the
 *  key the queue holds, so a second workout made offline reuses it: a second key of the same name
 *  would be refused at sync. One whose name the server already has is left out. */
export const withQueuedOwn = (mine: MyExercise[], items: OutboxItem[]): MyExercise[] => {
  const keys = new Set(mine.map((m) => m.key))
  const names = new Set(mine.map((m) => normalizeName(m.name)))
  const queued: MyExercise[] = []
  for (const i of items) {
    if (i.kind !== 'workout') continue
    for (const e of i.body.exercises ?? []) {
      if (!e.key.startsWith('m:') || !e.name || keys.has(e.key) || names.has(normalizeName(e.name))) continue
      keys.add(e.key)
      names.add(normalizeName(e.name))
      queued.push({ key: e.key, name: e.name, measure: e.measure, bodyweight: e.bodyweight ?? false, updatedAt: new Date(i.createdAt).toISOString() })
    }
  }
  return [...mine, ...queued.sort((a, b) => a.name.localeCompare(b.name))]
}

export const failedItems = (items: OutboxItem[]): OutboxItem[] => items.filter((i) => i.status === 'failed')

/** "1 entry", "3 entries". */
export const entriesWord = (n: number): string => `${n} ${n === 1 ? 'entry' : 'entries'}`

/** "Includes 1 entry waiting to sync". */
export const ringNote = (n: number): string => `Includes ${entriesWord(n)} waiting to sync`

/** "1 entry didn't sync". */
export const failedLine = (n: number): string => `${entriesWord(n)} didn't sync`

/** Sign out with entries waiting: "2 entries haven't synced yet." */
export const signOutLine = (n: number): string =>
  n === 1
    ? "1 entry hasn't synced yet. It stays on this phone and syncs when you sign in again."
    : `${entriesWord(n)} haven't synced yet. They stay on this phone and sync when you sign in again.`

const shortDay = (day: string): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const workoutLabel = (kind: string, sport: string | null | undefined): string =>
  (kind === 'sport' ? SPORTS.find((s) => s.sport === sport)?.label : null) ?? KINDS.find((k) => k.kind === kind)?.label ?? 'Workout'

/** The two lines the didn't-sync sheet shows for an entry: "Snack · 4:30 pm, 26 Dec" over
 *  "Samosa, filter coffee". Figures go through the privacy mask. */
export const entryLines = (item: OutboxItem, timeZone: string, masked: boolean): { title: string; line: string } => {
  switch (item.kind) {
    case 'meal':
      return { title: `${SLOT_LABEL[item.body.slot]} · ${timeIn(item.body.eatenAt, timeZone)}, ${shortDay(dayOf(item.body.eatenAt, timeZone))}`, line: itemsLine(item.body) }
    case 'workout':
      return { title: `${workoutLabel(item.body.kind, item.body.sport)} · ${timeIn(item.body.at, timeZone)}, ${shortDay(dayOf(item.body.at, timeZone))}`, line: `${item.body.minutes} min · ${item.body.effort}${item.body.exercises?.length ? ` · ${exercisesWord(item.body.exercises.length)}` : ''}` }
    case 'weight':
      return { title: `Weight · ${shortDay(item.day)}`, line: healthText(item.body.weightG, 'weight', masked) }
    case 'water':
      return { title: `Water · ${shortDay(item.day)}`, line: masked ? '• glasses' : `${item.body.glasses} ${item.body.glasses === 1 ? 'glass' : 'glasses'}` }
  }
}

/** "Synced 2 entries", once a drain lands something. */
export const syncedLine = (n: number): string => `Synced ${entriesWord(n)}`
