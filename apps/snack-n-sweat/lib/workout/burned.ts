// The calories-burned preview on workout entry (design 11, D7): MET × kg × hours from one 2024
// Adult Compendium activity per kind, sport and effort, the same rule snw-api applies when it
// saves (services/activities.ts). The server's figure is the one stored; this is the preview.
import type { Activity, ActivityTable, Effort, Sport, WorkoutExercise, WorkoutKind } from '@snack-n-sweat/types'
import { groupDigits } from '@/lib/format/health'

export const KINDS: { kind: WorkoutKind; label: string }[] = [
  { kind: 'walk', label: 'Walk' }, { kind: 'run', label: 'Run' }, { kind: 'cycle', label: 'Cycle' }, { kind: 'gym', label: 'Gym' },
  { kind: 'yoga', label: 'Yoga' }, { kind: 'swim', label: 'Swim' }, { kind: 'sport', label: 'Sport' }, { kind: 'other', label: 'Other' },
]

export const SPORTS: { sport: Sport; label: string }[] = [
  { sport: 'badminton', label: 'Badminton' }, { sport: 'cricket', label: 'Cricket' }, { sport: 'football', label: 'Football' },
  { sport: 'tennis', label: 'Tennis' }, { sport: 'table_tennis', label: 'Table tennis' }, { sport: 'basketball', label: 'Basketball' },
  { sport: 'volleyball', label: 'Volleyball' },
]

export const MINUTE_CHIPS = [15, 30, 45, 60, 90]

export type ActivityVariant = NonNullable<Activity['variant']>

/** The activity for a workout, or null for Other. A variant row only when one is asked for, as snw-api matches. */
export const activityFor = (table: ActivityTable, kind: WorkoutKind, sport: Sport | null, effort: Effort, variant: ActivityVariant | null = null): Activity | null =>
  table.activities.find((a) => a.kind === kind && a.sport === (kind === 'sport' ? sport : null) && a.effort === effort && (a.variant ?? null) === variant) ?? null

/** A Gym workout whose exercises are all bodyweight uses the calisthenics rows (SNW-120 6.2), as snw-api's `variantFor`. */
export const variantFor = (kind: WorkoutKind, exercises: Pick<WorkoutExercise, 'bodyweight'>[] | undefined): ActivityVariant | null =>
  kind === 'gym' && exercises?.length && exercises.every((e) => e.bodyweight) ? 'bodyweight' : null

/** kcal = MET × kg × hours, rounded to the nearest 10: the figure isn't good to the last kcal. */
export const burnedKcal = (met10: number, weightG: number, minutes: number): number =>
  Math.round((met10 * weightG * minutes) / (10 * 1000 * 60) / 10) * 10

/** True when the Compendium has one value for every effort of this kind (cricket, table tennis). */
export const effortDoesNotChange = (table: ActivityTable, kind: WorkoutKind, sport: Sport | null): boolean => {
  const codes = (['easy', 'moderate', 'hard'] as Effort[]).map((e) => activityFor(table, kind, sport, e)?.code)
  return codes.every((c) => c && c === codes[0])
}

export type BurnedPreview =
  | { kind: 'estimate'; kcal: number; line: string; under: string; spoken: string }
  | { kind: 'needs-weight'; line: string }
  | { kind: 'none'; line: string }

const kg = (g: number) => (Math.round(g / 100) / 10).toFixed(1)

/** "8 Aug" for a day key. */
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** What the preview card says (design 2.6, 11.7). `weightDay` is the day of the weight used. */
export const burnedPreview = (input: {
  table: ActivityTable
  kind: WorkoutKind
  sport: Sport | null
  effort: Effort
  minutes: number
  weightG: number | null
  weightDay: string | null
  today: string
  masked: boolean
  /** The workout's exercises: only whether each is bodyweight counts, never their sets. */
  exercises?: Pick<WorkoutExercise, 'bodyweight'>[]
}): BurnedPreview => {
  const { table, kind, sport, effort, minutes, weightG, weightDay, today, masked, exercises } = input
  if (kind === 'sport' && !sport) return { kind: 'none', line: 'Pick a sport to see calories burned' }
  const activity = activityFor(table, kind, sport, effort, variantFor(kind, exercises))
  if (!activity) return { kind: 'none', line: `No estimate for ${kind === 'other' ? 'Other' : 'this workout'}` }
  if (weightG === null) return { kind: 'needs-weight', line: 'Add your weight to see calories burned' }
  const kcal = burnedKcal(activity.met10, weightG, minutes)
  const old = weightDay && Date.parse(`${today}T00:00:00Z`) - Date.parse(`${weightDay}T00:00:00Z`) > 90 * 24 * 60 * 60 * 1000
  const from = old && weightDay ? `your weight from ${shortDay(weightDay)}` : `your weight (${masked ? '••' : kg(weightG)} kg)`
  return {
    kind: 'estimate',
    kcal,
    line: masked ? 'About ••• kcal burned' : `About ${groupDigits(kcal)} kcal burned`,
    under: `From ${from} and the Compendium's value for ${activity.description.toLowerCase()} (${(activity.met10 / 10).toFixed(1)} MET)`,
    spoken: masked ? 'Estimated kilocalories burned, hidden' : `Estimated ${kcal} kilocalories burned`,
  }
}

