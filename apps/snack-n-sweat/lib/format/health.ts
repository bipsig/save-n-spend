// Every figure the app shows goes through `formatHealth`, so privacy mode masks all of them in
// one place (design 7). Like Save n Spend's formatMoney, it reads the mask imperatively; a
// component that shows a figure calls `usePrivacyMask()` so a peek re-renders it.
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
  }
}

/** "2 of 4", or "2" with no goal; masked "• of •". */
export const countText = (n: number, of: number | null, masked: boolean): string => {
  if (masked) return of === null ? '•' : '• of •'
  return of === null ? String(n) : `${n} of ${of}`
}

/** What VoiceOver reads for a masked figure. */
export const HIDDEN_LABEL = 'Hidden'

export const masked = (): boolean => {
  const { privacyMode, peeking } = useSettings.getState()
  return isMasked(privacyMode, peeking)
}

export const formatHealth = (value: number, kind: HealthKind): string => healthText(value, kind, masked())

/** Subscribes the component to the mask; the boolean is there when a screen needs it. */
export const usePrivacyMask = (): boolean => useSettings((s) => isMasked(s.privacyMode, s.peeking))
