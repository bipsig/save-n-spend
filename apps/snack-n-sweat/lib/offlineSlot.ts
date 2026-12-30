// Where lib/api/client saves a GET's answer for offline use. Pure, so it's tested under node.
// After Save n Spend's lib/offlineSlot.ts (gaps row 91): a path whose answer is relative to today
// is saved under the day it covered, so offline after midnight a saved copy from yesterday is
// never read back as today (SNW-73, SNW-78).
import { todayIn } from './days'

/** The day a path's answer covers when the path itself names none, cut in the account's zone.
 *  Null for a path that names its own dates (`/day?date=`, `/day/month?month=`, `from&to`). */
export const windowOf = (path: string, now: Date, timeZone: string): string | null => {
  const [base, query = ''] = path.split('?')
  // GET /day with no date is today's day.
  if (base === '/day' && !query.split('&').some((p) => p.startsWith('date='))) return todayIn(timeZone, now)
  return null
}

/** The key a GET's answer is saved and read under. Without a zone the window is left out. */
export const offlinePath = (path: string, now: Date = new Date(), timeZone?: string | null): string => {
  const window = timeZone ? windowOf(path, now, timeZone) : null
  return window ? `${path}#${window}` : path
}
