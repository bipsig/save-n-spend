// Hands a logged workout from the row that was tapped to the workout screen. Read once.
import type { Workout } from '@snack-n-sweat/types'

let editing: Workout | null = null

export const openWorkoutForEdit = (workout: Workout): void => {
  editing = workout
}

export const takeEditingWorkout = (): Workout | null => {
  const w = editing
  editing = null
  return w
}
