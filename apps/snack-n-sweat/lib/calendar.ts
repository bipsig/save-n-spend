// The month calendar on Progress → Days (SNW-69, design 4): a dot for a day with a meal, a ring
// round it for a finished day within the daily target. "Within target" is the server's day rule
// (snw-api `dayFacts.withinTarget`); the phone never works it out. Pure, so it's tested under node.
import type { MonthReply } from '@snack-n-sweat/types'
import { addDays, todayIn } from './days'
import type { OutboxItem } from './outbox'
import { itemDay } from './pendingDay'

export const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

/** Said once wherever within-target shows (design 3.4). */
export const TARGET_NOTE = 'Counted against your current daily target.'

export const NO_TARGET_LINE = 'Set a daily target to see the days within it'

export const monthPath = (month: string): string => `/day/month?month=${month}`

const at = (day: string) => new Date(`${day}T12:00:00Z`)

/** "December 2026". */
export const monthLabel = (month: string): string => at(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** "December". */
const monthName = (month: string): string => at(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })

/** The month `n` months after `month` (negative for before). */
export const addMonths = (month: string, n: number): string => {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

export const daysInMonth = (month: string): number => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** The month's days in Monday-first weeks, a null for each blank before the 1st. */
export const monthGrid = (month: string): (string | null)[] => {
  const first = `${month}-01`
  const blanks = (at(first).getUTCDay() + 6) % 7
  return [...Array<null>(blanks).fill(null), ...Array.from({ length: daysInMonth(month) }, (_, i) => addDays(first, i))]
}

/** The arrows: back to the account's first month, forward to this one. */
export const monthBounds = (month: string, today: string, since: string) => ({
  canBack: month > since.slice(0, 7),
  canForward: month < today.slice(0, 7),
})

/** A meal waiting on the phone adds its dot; it never adds a ring (design 4.4). */
export const waitingMealDays = (items: OutboxItem[], timeZone: string): Set<string> =>
  new Set(items.filter((i) => i.kind === 'meal' && i.status === 'queued').map((i) => itemDay(i, timeZone)))

export type Cell = {
  day: string
  /** "23". */
  n: number
  /** Future, or before the account: dimmed, not a button. */
  out: boolean
  today: boolean
  logged: boolean
  /** The ring. Never on today, never with privacy mode on. */
  within: boolean
  label: string
}

const spokenDay = (day: string): string => at(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '')

/** One cell for each day of the grid (null for a blank). */
export const monthCells = (reply: MonthReply, waiting: Set<string>, masked: boolean): (Cell | null)[] => {
  const byDay = new Map(reply.days.map((d) => [d.day, d]))
  return monthGrid(reply.month).map((day) => {
    if (day === null) return null
    const fact = byDay.get(day)
    const isToday = day === reply.today
    const out = day > reply.today || day < reply.since
    const logged = !out && (!!fact || waiting.has(day))
    const within = !masked && !isToday && fact?.withinTarget === true
    const what = out ? null : isToday ? (logged ? 'logged so far' : 'nothing logged yet') : !logged ? 'nothing logged' : within ? 'logged, within your daily target' : 'logged'
    const label = isToday ? `Today, ${what}` : what ? `${spokenDay(day)}, ${what}` : spokenDay(day)
    return { day, n: Number(day.slice(8)), out, today: isToday, logged, within, label }
  })
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** "Logged on 18 days · within target on 11", or the line for no target, privacy mode, or nothing yet. */
export const monthSummary = (reply: MonthReply, cells: (Cell | null)[], masked: boolean): string => {
  const logged = cells.filter((c) => c?.logged).length
  if (logged === 0) return reply.month === reply.today.slice(0, 7) ? `Nothing logged in ${monthName(reply.month)} yet` : `Nothing logged in ${monthName(reply.month)}`
  const head = `Logged on ${days(logged)}`
  if (reply.kcalTarget === null) return `${head} · no daily target set`
  if (masked) return `${head} · within target hidden`
  const within = reply.days.filter((d) => d.withinTarget === true && d.day !== reply.today).length
  return `${head} · within target on ${within}`
}

/** The month on screen first: this month in the account's zone. */
export const thisMonth = (timeZone: string, now: Date = new Date()): string => todayIn(timeZone, now).slice(0, 7)

/** "No saved copy of November. Connect to open it." */
export const noSavedMonth = (month: string): string => `No saved copy of ${monthName(month)}. Connect to open it.`
