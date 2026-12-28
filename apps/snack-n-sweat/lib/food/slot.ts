// The meal slot picked from the time of day in the account's zone; the user can change it.
import type { Slot } from '@snack-n-sweat/types'

export const hourIn = (at: Date, timeZone: string): number =>
  Number(at.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone })) % 24

/** 4–11 breakfast, 11–16 lunch, 16–19 snack, 19–4 dinner; after midnight reads as dinner too. */
export const slotFor = (at: Date, timeZone: string): Slot => {
  const h = hourIn(at, timeZone)
  if (h >= 4 && h < 11) return 'breakfast'
  if (h >= 11 && h < 16) return 'lunch'
  if (h >= 16 && h < 19) return 'snack'
  return 'dinner'
}
