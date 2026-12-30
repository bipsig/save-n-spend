// Day keys (`YYYY-MM-DD`) cut in the account's zone, as the server cuts them. Pure.

/** Today's day key in `timeZone`. */
export const todayIn = (timeZone: string, now: Date = new Date()): string =>
  // en-CA formats as YYYY-MM-DD.
  now.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })

/** The first day with history, where the calendar and the weekly reviews start: the server's
 *  `firstDay` (older than the account when restored history is), else the day it was made. */
export const firstDayOf = (user: { since: string; firstDay?: string }, timeZone: string): string =>
  user.firstDay ?? todayIn(timeZone, new Date(user.since))

/** The day key `n` days after `day` (negative for before). Calendar arithmetic, no zone. */
export const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Days from `from` to `to`, both counted: 1 for a single day. */
export const dayCount = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1

// Labels for a day key, built at noon UTC so no zone can move them a day.
const label = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })

/** The Monday of `day`'s week, Monday to Sunday. */
export const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7))

/** "Mon". */
export const weekdayShort = (day: string): string => label(day, { weekday: 'short' })

/** "21 Dec". */
export const dayMonth = (day: string): string => label(day, { day: 'numeric', month: 'short' })

/** A real `YYYY-MM-DD` day (not 2026-02-30). */
export const isDayKey = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
