// The four goals (design 2.7, mockup 06): their bounds, steps and words, matching snw-api's
// putGoalsSchemas so a stepper can never offer a value the server refuses. No suggested or
// "ideal" value anywhere: an unset goal stays unset until the person picks a number. Pure.
import type { Goals } from '@snack-n-sweat/types'
import { groupDigits } from '@/lib/format/health'

export type GoalKey = keyof Goals

export type GoalField = {
  key: GoalKey
  label: string
  /** The small line beside the label. */
  sub: string
  min: number
  max: number
  step: number
  /** The value as the stepper shows and types it, and back. */
  toText: (value: number) => string
  fromText: (text: string) => number | null
  unit: string
}

const wholeNumber = (text: string): number | null => (/^\d{1,5}$/.test(text.trim()) ? Number(text.trim()) : null)

export const GOAL_FIELDS: GoalField[] = [
  {
    key: 'kcalTarget', label: 'Daily kcal target', sub: 'Steps of 50', min: 1_000, max: 5_000, step: 50, unit: 'kcal',
    toText: (v) => String(v), fromText: wholeNumber,
  },
  {
    key: 'workoutsPerWeek', label: 'Workouts a week', sub: 'Any kind counts', min: 0, max: 14, step: 1, unit: 'a week',
    toText: (v) => String(v), fromText: wholeNumber,
  },
  {
    key: 'targetWeightG', label: 'Target weight', sub: 'Optional', min: 20_000, max: 400_000, step: 100, unit: 'kg',
    toText: (g) => (g / 1000).toFixed(1),
    fromText: (text) => (/^\d{1,3}(\.\d)?$/.test(text.trim()) ? Math.round(Number(text.trim()) * 10) * 100 : null),
  },
  {
    key: 'waterGlasses', label: 'Water a day', sub: 'Glasses', min: 0, max: 20, step: 1, unit: 'glasses',
    toText: (v) => String(v), fromText: wholeNumber,
  },
]

export const fieldFor = (key: GoalKey): GoalField => GOAL_FIELDS.find((f) => f.key === key) as GoalField

export const EMPTY_GOALS: Goals = { kcalTarget: null, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null }

/** One step up or down, kept inside the bounds. From unset, either button starts at the minimum. */
export const stepGoal = (field: GoalField, value: number | null, dir: 1 | -1): number => {
  if (value === null) return field.min
  const snapped = Math.round(value / field.step) * field.step
  return Math.min(field.max, Math.max(field.min, snapped + dir * field.step))
}

/** What's wrong with typed text, or null when it is empty or fine. */
export const goalProblem = (field: GoalField, text: string): string | null => {
  if (!text.trim()) return null
  const value = field.fromText(text)
  const shown = (v: number) => (field.key === 'kcalTarget' ? groupDigits(v) : field.toText(v))
  const range = `${shown(field.min)} to ${shown(field.max)}`
  if (value === null) return field.key === 'targetWeightG' ? 'Type a weight like 68.5' : 'Type a whole number'
  if (value < field.min || value > field.max) return `Pick ${range}${field.key === 'targetWeightG' ? ' kg' : ''}`
  if (value % field.step !== 0) return `Use steps of ${field.step}`
  return null
}

/** Typed text to a goal: empty is unset; null when it can't be sent. */
export const parseGoal = (field: GoalField, text: string): { ok: true; value: number | null } | { ok: false } =>
  !text.trim() ? { ok: true, value: null } : goalProblem(field, text) ? { ok: false } : { ok: true, value: field.fromText(text) }

/** A goal's row text: "2,000 kcal", "4 a week", "68.0 kg", "8 glasses", or "Not set". Masked keeps the unit. */
export const goalText = (field: GoalField, value: number | null, masked: boolean): string => {
  if (value === null) return 'Not set'
  if (masked) return `${field.key === 'kcalTarget' ? '•••' : '••'} ${field.unit}`
  const shown = field.key === 'kcalTarget' ? groupDigits(value) : field.toText(value)
  return field.key === 'waterGlasses' && value === 1 ? '1 glass' : `${shown} ${field.unit}`
}

export const sameGoals = (a: Goals, b: Goals): boolean => GOAL_FIELDS.every((f) => a[f.key] === b[f.key])
