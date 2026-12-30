// Deleting a meal or a workout: hidden at once, Undo for 5 seconds, then DELETE. The commit
// waits for the reads to refetch, so the row doesn't flash back before /day has dropped it.
import { del } from '@/lib/api/client'
import { ApiError } from '@/lib/api/error'
import type { Meal, Routine, UsualMeal, Workout } from '@snack-n-sweat/types'
import { queryClient } from '@/lib/query/useApiQuery'
import { SLOT_LABEL } from '@/lib/today'
import { KINDS, SPORTS } from '@/lib/workout/burned'
import { deleteWithUndo } from '@/store/pendingDeletes'

const send = async (path: string, idempotencyKey: string) => {
  try {
    await del(path, { idempotencyKey })
  }
  catch (err) {
    // Already gone (deleted on another phone): what the user asked for is true.
    if (!(err instanceof ApiError && err.code === 'not_found')) throw err
  }
  await queryClient.invalidateQueries()
}

export const mealKey = (id: string) => `meal:${id}`
export const workoutKey = (id: string) => `workout:${id}`
export const usualKey = (id: string) => `usual:${id}`
export const routineKey = (id: string) => `routine:${id}`

export const deleteMeal = (meal: Pick<Meal, '_id' | 'slot'>): void =>
  deleteWithUndo(mealKey(meal._id), SLOT_LABEL[meal.slot], (key) => send(`/meals/${meal._id}`, key))

/** "Badminton", "Run": what the toast and the row call a workout. */
export const workoutName = (w: Pick<Workout, 'kind' | 'sport'>): string =>
  (w.kind === 'sport' ? SPORTS.find((s) => s.sport === w.sport)?.label : null) ?? KINDS.find((k) => k.kind === w.kind)?.label ?? 'Workout'

export const deleteWorkout = (w: Pick<Workout, '_id' | 'kind' | 'sport'>): void =>
  deleteWithUndo(workoutKey(w._id), workoutName(w), (key) => send(`/workouts/${w._id}`, key))

/** A usual meal off the chips: gone at once, Undo for 5 seconds. The meals logged from it stay. */
export const deleteUsualMeal = (u: Pick<UsualMeal, '_id' | 'name'>): void =>
  deleteWithUndo(usualKey(u._id), u.name, (key) => send(`/usual-meals/${u._id}`, key))

/** A routine off Your routines and Start from: gone at once, Undo for 5 seconds. Workouts started from it stay. */
export const deleteRoutine = (r: Pick<Routine, '_id' | 'name'>): void =>
  deleteWithUndo(routineKey(r._id), r.name, (key) => send(`/routines/${r._id}`, key))
