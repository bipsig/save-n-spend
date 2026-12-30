// Day keys (`YYYY-MM-DD`) cut in the account's zone, as the server cuts them. Pure.

/** Today's day key in `timeZone`. */
export const todayIn = (timeZone: string, now: Date = new Date()): string =>
  // en-CA formats as YYYY-MM-DD.
  now.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })

/** The day key `n` days after `day` (negative for before). Calendar arithmetic, no zone. */
export const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Labels for a day key, built at noon UTC so no zone can move them a day.
const label = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })

/** The Monday of `day`'s week, Monday to Sunday. */
export const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7))

/** "Mon". */
export const weekdayShort = (day: string): string => label(day, { weekday: 'short' })

/** "21 Dec". */
export const dayMonth = (day: string): string => label(day, { day: 'numeric', month: 'short' })
