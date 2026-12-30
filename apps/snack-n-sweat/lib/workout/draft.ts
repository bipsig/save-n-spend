// The workout being added, kept on the phone while it's typed (SNW-120 7.4), so sets can go in
// between sets at the gym and the screen can be closed and opened again. Only a new workout, never
// an edit. A draft with an exercise in it comes back for 12 hours; saving or Start fresh clears it.
import * as FileSystem from 'expo-file-system/legacy'
import type { Effort, Sport, WorkoutKind } from '@snack-n-sweat/types'
import { timeIn } from '@/lib/today'
import { KINDS } from './burned'
import type { DraftExercise } from './exercises'

const FILE = `${FileSystem.documentDirectory}snw-workout-draft.json`

/** How long a draft is offered back. */
export const DRAFT_MAX_MS = 12 * 60 * 60 * 1000
/** Written this long after the last change. */
export const DRAFT_WRITE_MS = 500

export type WorkoutDraft = {
  v: 1
  clientId: string
  /** When the first exercise went in: "Carry on from 7:10 pm". */
  startedAt: number
  savedAt: number
  kind: WorkoutKind
  sport: Sport | null
  minutes: number
  custom: boolean
  effort: Effort
  exercises: DraftExercise[]
  /** Started from a routine: the server counts a use of it. */
  routineId?: string
  alsoRoutine: boolean
  routineName: string
}

/** The draft to offer back, or null: the wrong shape, no exercise, or 12 hours old. */
export const freshDraft = (d: unknown, now: number): WorkoutDraft | null => {
  const draft = d as WorkoutDraft | null
  if (!draft || draft.v !== 1 || typeof draft.clientId !== 'string' || !Array.isArray(draft.exercises) || !draft.exercises.length) return null
  if (typeof draft.savedAt !== 'number' || now - draft.savedAt >= DRAFT_MAX_MS || draft.savedAt > now + 60_000) return null
  return draft
}

/** The draft on this phone that can be carried on with, or null. An old or broken one is removed. */
export const readDraft = async (now: number = Date.now()): Promise<WorkoutDraft | null> => {
  try {
    if (!(await FileSystem.getInfoAsync(FILE)).exists) return null
    const draft = freshDraft(JSON.parse(await FileSystem.readAsStringAsync(FILE)), now)
    if (!draft) await clearDraft()
    return draft
  }
  catch {
    await clearDraft()
    return null
  }
}

/** Kept only while it has an exercise: a walk being added has nothing worth bringing back. */
export const writeDraft = async (draft: WorkoutDraft): Promise<void> => {
  if (!draft.exercises.length) return clearDraft()
  await FileSystem.writeAsStringAsync(FILE, JSON.stringify(draft)).catch(() => {})
}

export const clearDraft = async (): Promise<void> => {
  await FileSystem.deleteAsync(FILE, { idempotent: true }).catch(() => {})
}

/** The Carry on card: "Carry on from 7:10 pm" over "Gym · 4 exercises · 9 sets so far". */
export const carryOnLines = (d: WorkoutDraft, timeZone: string): { title: string; line: string } => {
  const sets = d.exercises.reduce((n, e) => n + e.sets.length, 0)
  const kind = KINDS.find((k) => k.kind === d.kind)?.label ?? 'Workout'
  return {
    title: `Carry on from ${timeIn(new Date(d.startedAt).toISOString(), timeZone)}`,
    line: `${kind} · ${d.exercises.length} ${d.exercises.length === 1 ? 'exercise' : 'exercises'} · ${sets} ${sets === 1 ? 'set' : 'sets'} so far`,
  }
}
