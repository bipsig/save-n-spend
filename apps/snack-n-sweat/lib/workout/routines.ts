// Start from (Repeat and routines) and Your routines (SNW-120 4.5, 7.1, 7.3). Pure.
import type { Effort, Routine, RoutineBody, Sport, Workout, WorkoutKind } from '@snack-n-sweat/types'
import { KINDS } from './burned'
import { exerciseBody, exercisesWord, shortDay, type DraftExercise } from './exercises'

/** The kinds whose entry shows Start from and Exercises (E18). Others show Exercises only when a workout already has some. */
export const EXERCISE_KINDS: WorkoutKind[] = ['gym', 'yoga', 'other']

export const showsExercises = (kind: WorkoutKind, count: number): boolean => EXERCISE_KINDS.includes(kind) || count > 0

const kindLabel = (kind: WorkoutKind) => KINDS.find((k) => k.kind === kind)?.label ?? 'Workout'

/** "Repeat Mon 28 Dec". */
export const repeatLabel = (w: Pick<Workout, 'day'>): string => `Repeat ${shortDay(w.day)}`

/** The name a new routine starts with: "Gym · Wed 30 Dec". */
export const defaultRoutineName = (kind: WorkoutKind, day: string): string => `${kindLabel(kind)} · ${shortDay(day)}`

/** "Gym · 6 exercises · 50 min · used 9 times". */
export const routineLine = (r: Pick<Routine, 'kind' | 'exercises' | 'minutes' | 'uses'>): string =>
  [kindLabel(r.kind), exercisesWord(r.exercises.length), r.minutes ? `${r.minutes} min` : null, r.uses === 1 ? 'used once' : r.uses > 1 ? `used ${r.uses} times` : null]
    .filter(Boolean)
    .join(' · ')

/** "Filled from Push day · 6 exercises, 50 min". */
export const filledLine = (from: string, exercises: number, minutes: number): string => `Filled from ${from} · ${exercisesWord(exercises)}, ${minutes} min`

/** What Start from fills, and what its Undo puts back. */
export type FillShape = { kind: WorkoutKind; sport: Sport | null; minutes: number; custom: boolean; effort: Effort; exercises: DraftExercise[]; routineId?: string }

/** Compared after a fill: the first change to any of it ends the Undo, so an Undo never takes
 *  back what was typed after the fill. */
export const fillPrint = (s: FillShape): string => JSON.stringify([s.kind, s.sport, s.minutes, s.custom, s.effort, s.exercises, s.routineId ?? null])

/** Saved after the workout, given in full, so it needs nothing back from the workout's save. */
export const routineBody = (name: string, w: { kind: WorkoutKind; sport: Sport | null; minutes: number; effort: Effort; exercises: DraftExercise[] }): RoutineBody => ({
  name: name.trim(),
  kind: w.kind,
  sport: w.kind === 'sport' ? w.sport : null,
  minutes: w.minutes,
  effort: w.effort,
  exercises: w.exercises.map(exerciseBody),
})

/** Routines, most recently used first, as the server sends them; the ones being deleted left out. */
export const shownRoutines = (list: Routine[], hidden: (id: string) => boolean): Routine[] => list.filter((r) => !hidden(r._id))
