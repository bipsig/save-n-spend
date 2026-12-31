// Every figure the app shows goes through `formatHealth`, so privacy mode masks all of them in
// one place (design 7). Like Save n Spend's formatMoney, it reads the mask imperatively; a
// component that shows a figure calls `usePrivacyMask()` so a peek re-renders it.
import type { NutrientInfo, TargetKind } from '@snack-n-sweat/types'
import { isMasked, useSettings } from '@/store/settings'

export type HealthKind =
  /** "1,420" — the ring's big number. */
  | 'kcalNumber'
  /** "1,420 kcal". */
  | 'kcal'
  /** target − eaten: "580 kcal left" or "120 kcal over" (words for the direction, not a sign). */
  | 'kcalLeft'
  /** "About 290 kcal burned" on an entry; Today's hero says it this way too. */
  | 'burned'
  /** grams: "71.4 kg". */
  | 'weight'
  /** grams: "−0.6 kg", "+0.4 kg", "No change". */
  | 'weightChange'
  /** a past average − the target: "57 under your target", "120 over your target", "On your target". */
  | 'kcalVsTarget'
  /** the same, short, after "Daily target 2,000 · ": "57 under", "120 over", "on target". */
  | 'kcalGap'
  /** "135 min". */
  | 'minutes'
  /** target − eaten on a finished day: "180 kcal under your target", "120 kcal over your target"
   *  (SNW-69's day screen; a day that's over has nothing "left"). No tolerance: the day rule. */
  | 'kcalUnder'
  /** grams lifted in a set: "50 kg", "12.5 kg" (SNW-120). */
  | 'lift'
  /** reps in a set: "12". */
  | 'reps'
  /** a set's time: "1:05", "1:02:30". */
  | 'seconds'
  /** rep·grams, a weighted exercise's volume: "2,340 kg". */
  | 'liftVolume'

/** A gap this small or smaller reads as on the target: half the goals stepper's 50. The weekly
 *  average rule only: a day is judged by snw-api's `dayFacts.withinTarget`, with no tolerance
 *  (snw-weekly-review-design.md, "Two target rules"). */
export const ON_TARGET_KCAL = 25

/** Indian grouping, as the app's users read numbers: 1,25,000. */
export const groupDigits = (n: number): string => {
  const [whole, frac] = Math.abs(n).toString().split('.')
  const last3 = whole.slice(-3)
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${n < 0 ? '−' : ''}${rest ? `${rest},` : ''}${last3}${frac ? `.${frac}` : ''}`
}

const kg = (grams: number): string => (Math.round(grams / 100) / 10).toFixed(1)

/** A lifted weight as it is typed: "50", "12.5", "47.25" (grams kept to 10 g). */
export const liftKg = (grams: number): string => String(Math.round(grams / 10) / 100)

/** "1:05", "12:00", "1:02:30". */
export const clockText = (seconds: number): string => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** The text for a figure; `masked` hides the number and keeps the words. */
export const healthText = (value: number, kind: HealthKind, masked: boolean): string => {
  switch (kind) {
    case 'kcalNumber':
      return masked ? '•••' : groupDigits(Math.round(value))
    case 'kcal':
      return `${masked ? '•••' : groupDigits(Math.round(value))} kcal`
    case 'kcalLeft':
      if (masked) return '••• kcal left'
      return value >= 0 ? `${groupDigits(Math.round(value))} kcal left` : `${groupDigits(Math.round(-value))} kcal over`
    case 'burned':
      return masked ? 'About ••• kcal burned' : `About ${groupDigits(Math.round(value))} kcal burned`
    case 'weight':
      return masked ? '•• kg' : `${kg(value)} kg`
    case 'weightChange': {
      if (masked) return '•• kg'
      const k = kg(Math.abs(value))
      if (k === '0.0') return 'No change'
      return `${value < 0 ? '−' : '+'}${k} kg`
    }
    case 'kcalVsTarget':
    case 'kcalGap': {
      const long = kind === 'kcalVsTarget'
      if (masked) return long ? 'target •••' : '•••'
      const gap = Math.round(value)
      if (Math.abs(gap) <= ON_TARGET_KCAL) return long ? 'On your target' : 'on target'
      return `${groupDigits(Math.abs(gap))} ${gap < 0 ? 'under' : 'over'}${long ? ' your target' : ''}`
    }
    case 'minutes':
      return `${masked ? '•••' : groupDigits(Math.round(value))} min`
    case 'kcalUnder': {
      if (masked) return 'target •••'
      const gap = Math.round(value)
      if (gap === 0) return 'On your target'
      return `${groupDigits(Math.abs(gap))} kcal ${gap > 0 ? 'under' : 'over'} your target`
    }
    case 'lift':
      return `${masked ? '••' : liftKg(value)} kg`
    case 'reps':
      return masked ? '••' : groupDigits(value)
    case 'seconds':
      return masked ? '••' : clockText(value)
    case 'liftVolume':
      return `${masked ? '••' : groupDigits(Math.round(value / 1000))} kg`
  }
}

/** A nutrient amount in 1/1000 of its unit, in the unit with the nutrient's decimals: "32.4",
 *  "78" (no trailing zero), "1,840", "< 0.1" for a trace the decimals can't show. 100 and up
 *  shows whole units. */
export const nutrientAmount = (v: number, digits: number): string => {
  const x = v / 1000
  if (x === 0) return '0'
  const d = x >= 100 ? 0 : digits
  const rounded = Math.round(x * 10 ** d) / 10 ** d
  if (rounded === 0) return `< ${(1 / 10 ** d).toFixed(d)}`
  return groupDigits(Number(rounded.toFixed(d)))
}

type Unit = Pick<NutrientInfo, 'unit' | 'digits'>

/** A no-break space: at the largest text sizes "15.7 g" wraps as one piece, never leaving "g" alone. */
const NB = '\u00a0'

/** "32.4 g", "at least 28 g"; masked "•• g". `atLeast` when some of what was eaten has no figure. */
export const nutrientText = (v: number, info: Unit, masked: boolean, atLeast = false): string =>
  `${atLeast ? 'at least ' : ''}${masked ? '••' : nutrientAmount(v, info.digits)}${NB}${info.unit}`

/** "62 of 120 g"; masked "•• of •• g". */
export const nutrientOfText = (v: number, target: number, info: Unit, masked: boolean, atLeast = false): string =>
  `${atLeast ? 'at least ' : ''}${masked ? '•• of ••' : `${nutrientAmount(v, info.digits)} of ${nutrientAmount(target, info.digits)}`}${NB}${info.unit}`

/** target − eaten in words, as kcal does: "58 g left", "12 g over". With a part not known, "at
 *  most 58 g left" or "at least 12 g over", which stay true whatever the missing part is. */
export const nutrientLeftText = (left: number, info: Unit, masked: boolean, atLeast = false): string => {
  if (masked) return `••${NB}${info.unit} left`
  const amount = `${nutrientAmount(Math.abs(left), info.digits)}${NB}${info.unit}`
  if (left >= 0) return `${atLeast ? 'at most ' : ''}${amount} left`
  return `${atLeast ? 'at least ' : ''}${amount} over`
}

/** A target row's kind (SNW-113) and whether its day is over (Q12). */
export type GapContext = { kind: TargetKind; finished: boolean }

/**
 * target − eaten in words, for both kinds. Today, a Reach target counts down, "18 g to go", then
 * says "Reached"; a Limit reads as `nutrientLeftText`. A finished day says "9 g under your
 * target" or "240 mg over your target", and "Reached" for a Reach. With a part not known, "at
 * most" under and "at least" over; a Reach day whose known part is there is reached. Masked keeps
 * one shape per kind and day, so it never says Reached.
 */
export const nutrientGapText = (left: number, info: Unit, masked: boolean, atLeast: boolean, { kind, finished }: GapContext, spoken = false): string => {
  const under = finished ? 'under your target' : kind === 'reach' ? 'to go' : 'left'
  if (masked) return `••${NB}${info.unit} ${under}`
  if (kind === 'reach' && left <= 0) return spoken ? 'reached' : 'Reached'
  if (kind === 'limit' && !finished) return nutrientLeftText(left, info, false, atLeast)
  const amount = spoken ? nutrientSpoken(Math.abs(left), info, false) : `${nutrientAmount(Math.abs(left), info.digits)}${NB}${info.unit}`
  if (left >= 0) return `${atLeast ? 'at most ' : ''}${amount} ${under}`
  return `${atLeast ? 'at least ' : ''}${amount} over your target`
}

const UNIT_WORD: Record<NutrientInfo['unit'], [one: string, many: string]> = { g: ['gram', 'grams'], mg: ['milligram', 'milligrams'], 'µg': ['microgram', 'micrograms'] }

/** What VoiceOver reads for a nutrient figure: "at least 28 grams", "1 gram". */
export const nutrientSpoken = (v: number, info: Unit, masked: boolean, atLeast = false): string => {
  if (masked) return HIDDEN_LABEL
  const amount = nutrientAmount(v, info.digits).replace('< ', 'under ')
  const [one, many] = UNIT_WORD[info.unit]
  return `${atLeast ? 'at least ' : ''}${amount} ${amount === '1' ? one : many}`
}

/** "2 of 4", or "2" with no goal; masked "• of •". */
export const countText = (n: number, of: number | null, masked: boolean): string => {
  if (masked) return of === null ? '•' : '• of •'
  return of === null ? String(n) : `${n} of ${of}`
}

/** What VoiceOver reads for a set's time: "2 minutes 54 seconds". */
export const timeSpoken = (seconds: number): string => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const part = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : [])
  return [...part(h, 'hour'), ...part(m, 'minute'), ...part(s, 'second')].join(' ') || '0 seconds'
}

/** What VoiceOver reads for a lifted weight: "52.5 kilograms". */
export const kgSpoken = (grams: number): string => `${liftKg(grams)} kilograms`

/** What VoiceOver reads for a masked figure. */
export const HIDDEN_LABEL = 'Hidden'

export const masked = (): boolean => {
  const { privacyMode, peeking } = useSettings.getState()
  return isMasked(privacyMode, peeking)
}

export const formatHealth = (value: number, kind: HealthKind): string => healthText(value, kind, masked())

/** Subscribes the component to the mask; the boolean is there when a screen needs it. */
export const usePrivacyMask = (): boolean => useSettings((s) => isMasked(s.privacyMode, s.peeking))
