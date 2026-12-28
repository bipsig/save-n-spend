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
  /** "About 290 kcal burned" on an entry; Today says it with `burnedLine`. */
  | 'burned'
  /** grams: "71.4 kg". */
  | 'weight'
  /** grams: "−0.6 kg", "+0.4 kg", "No change". */
  | 'weightChange'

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
  }
}

/** "2 of 4", or "2" with no goal; masked "• of •". */
export const countText = (n: number, of: number | null, masked: boolean): string => {
  if (masked) return of === null ? '•' : '• of •'
  return of === null ? String(n) : `${n} of ${of}`
}

/** Today's line under the ring: shown beside the food figure, never taken off it (D7). */
export const burnedLine = (kcal: number, masked: boolean): string =>
  `Burned ${masked ? '•••' : `about ${groupDigits(Math.round(kcal))}`} kcal in workouts · estimate`

/** What VoiceOver reads for a masked figure. */
export const HIDDEN_LABEL = 'Hidden'

export const masked = (): boolean => {
  const { privacyMode, peeking } = useSettings.getState()
  return isMasked(privacyMode, peeking)
}

export const formatHealth = (value: number, kind: HealthKind): string => healthText(value, kind, masked())

/** Subscribes the component to the mask; the boolean is there when a screen needs it. */
export const usePrivacyMask = (): boolean => useSettings((s) => isMasked(s.privacyMode, s.peeking))
