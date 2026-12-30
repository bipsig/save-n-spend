// The weekly review's words (SNW-66), built on the phone from GET /review/week's numbers so
// privacy mode can mask every figure (decision W13). Facts only: no praise, blame or advice
// (W11). Pure, so it's tested under node; the card and the screen only lay it out.
import type { WeekReview } from '@snack-n-sweat/types'
import { addDays, dayMonth, mondayOf, weekdayShort } from './days'
import { countText, groupDigits, healthText, HIDDEN_LABEL } from './format/health'
import type { OutboxItem } from './outbox'
import { itemDay } from './pendingDay'
import { exercisesWord } from './workout/exercises'

/** The read for one week. By its Monday, never "last week": a saved copy then always holds the
 *  week its path names, across midnight on Monday too. */
export const weekPath = (start: string): string => `/review/week?start=${start}`

/** A week screen's `start` param: a real day key that is a Monday ("2026-02-30" is not). */
export const isWeekStart = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && mondayOf(s) === s

/** The Monday of the week before `today`'s. */
export const lastWeekStart = (today: string): string => addDays(mondayOf(today), -7)

/** The week Today asks for, or null when there's nothing to ask: hidden with ×, or over before
 *  the account was made. */
export const weekToAsk = ({ today, hiddenWeek, sinceDay }: { today: string; hiddenWeek: string | null; sinceDay: string | null }): string | null => {
  const start = lastWeekStart(today)
  if (start === hiddenWeek) return null
  return sinceDay !== null && addDays(start, 6) < sinceDay ? null : start
}

/** From Monday until × or the next Monday (W4); a week with nothing logged gets no card (W9). */
export const showsWeekCard = ({ reply, hiddenWeek, sinceDay }: { reply: WeekReview | undefined; hiddenWeek: string | null; sinceDay: string | null }): boolean =>
  !!reply && reply.state !== 'empty' && reply.week.start !== hiddenWeek && (sinceDay === null || reply.week.end >= sinceDay)

const dateOf = (day: string): number => Number(day.slice(8))
const sameMonth = (a: string, b: string): boolean => a.slice(0, 7) === b.slice(0, 7)

/** "21 to 27 Dec", "28 Dec to 3 Jan". */
export const rangeText = (from: string, to: string): string => `${sameMonth(from, to) ? dateOf(from) : dayMonth(from)} to ${dayMonth(to)}`

/** "Mon 21 to Sun 27 Dec". */
export const longRange = (from: string, to: string): string =>
  `${weekdayShort(from)} ${sameMonth(from, to) ? dateOf(from) : dayMonth(from)} to ${weekdayShort(to)} ${dayMonth(to)}`

/** "Sun 20 Dec". */
export const dayLabel = (day: string): string => `${weekdayShort(day)} ${dayMonth(day)}`

/** "Last week", "Your first week", or the dates for an older week. */
export const weekTitle = (start: string, today: string, state?: WeekReview['state']): string =>
  state === 'first' ? 'Your first week' : start === lastWeekStart(today) ? 'Last week' : rangeText(start, addDays(start, 6))

/** The card's line under its title. */
export const cardRange = (r: WeekReview): string => (r.state === 'first' ? longRange(r.from, r.week.end) : rangeText(r.week.start, r.week.end))

/** The week screen's subtitle. */
export const screenRange = (r: Pick<WeekReview, 'state' | 'from' | 'week'>): string =>
  r.state === 'first' ? `${longRange(r.from, r.week.end)} · from the day you joined` : longRange(r.week.start, r.week.end)

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** "Mon, Thu and Fri". */
const listWords = (words: string[]): string =>
  words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`

// ── Food (W6, W6b) ──────────────────────────────────────────────────────────

export const daysLogged = (n: number): string => `${plural(n, 'day', 'days')} logged`

/** "1,943 kcal a day". */
export const foodFigure = (r: WeekReview, masked: boolean): string =>
  r.food.avgKcal === null ? 'No meals logged' : `${healthText(r.food.avgKcal, 'kcal', masked)} a day`

/** The average against the target: "57 under your target", or "no daily target set". */
export const targetGap = (r: WeekReview, masked: boolean): string | null => {
  if (r.goals.kcalTarget === null) return 'no daily target set'
  return r.food.avgKcal === null ? null : healthText(r.food.avgKcal - r.goals.kcalTarget, 'kcalVsTarget', masked)
}

/** The card's food line: "6 days logged · 57 under your target". */
export const foodLine = (r: WeekReview, masked: boolean): string | null => {
  if (r.food.avgKcal === null) return null
  const gap = targetGap(r, masked)
  return [daysLogged(r.food.loggedDays), gap].filter(Boolean).join(' · ')
}

/** "Average of the 6 days you logged · estimate"; a first week adds ", out of 5". */
export const averageLine = (r: WeekReview): string | null => {
  if (r.food.avgKcal === null) return null
  const n = r.food.loggedDays
  const of = r.food.countedDays < 7 ? `, out of ${r.food.countedDays}` : ''
  return `${n === 1 ? 'The 1 day you logged' : `Average of the ${n} days you logged`}${of} · estimate`
}

/** "Daily target 2,000 · 57 under". */
export const dailyTargetLine = (r: WeekReview, masked: boolean): string => {
  const target = r.goals.kcalTarget
  if (target === null) return 'No daily target set'
  if (masked) return 'Daily target •••'
  const head = `Daily target ${groupDigits(target)}`
  return r.food.avgKcal === null ? head : `${head} · ${healthText(r.food.avgKcal - target, 'kcalGap', false)}`
}

/** Names the days left out of the average, and in a first week the days before the account. */
export const daysNotLogged = (r: WeekReview): string | null => {
  const missing = r.food.days.filter((d) => d.kcal === null).map((d) => weekdayShort(d.day))
  const before: string[] = []
  for (let d = r.week.start; d < r.from; d = addDays(d, 1)) before.push(weekdayShort(d))
  const parts: string[] = []
  if (missing.length && r.food.loggedDays > 0) {
    parts.push(before.length
      ? `Nothing logged on ${listWords(missing)}.`
      : `Nothing logged on ${listWords(missing)}, so ${missing.length === 1 ? "it isn't" : "they aren't"} in the average.`)
  }
  if (before.length) parts.push(`${listWords(before)} ${before.length === 1 ? 'was' : 'were'} before you joined.`)
  return parts.length ? parts.join(' ') : null
}

export type WeekBar = { day: string; letter: string; kind: 'before' | 'none' | 'logged'; share: number }

/** How high a bar stands when privacy mode hides the amounts: all the same. */
const MASKED_SHARE = 0.08

/** Seven bars, Monday to Sunday, against the taller of the target and the biggest day. */
export const weekBars = (r: WeekReview, masked: boolean): { bars: WeekBar[]; targetShare: number | null } => {
  const target = r.goals.kcalTarget
  const top = Math.max(target ?? 0, ...r.food.days.map((d) => d.kcal ?? 0))
  const bars = Array.from({ length: 7 }, (_, i): WeekBar => {
    const day = addDays(r.week.start, i)
    const kcal = r.food.days.find((d) => d.day === day)?.kcal ?? null
    const kind = day < r.from ? 'before' : kcal === null ? 'none' : 'logged'
    const share = kind !== 'logged' ? 0 : masked ? MASKED_SHARE : top > 0 ? (kcal as number) / top : 0
    return { day, letter: weekdayShort(day)[0], kind, share }
  })
  return { bars, targetShare: target === null ? null : masked ? 1 : top > 0 ? target / top : null }
}

/** What VoiceOver reads for the bars. */
export const barsLabel = (r: WeekReview, masked: boolean): string => {
  const head = `Eaten each day, Monday to Sunday. ${daysLogged(r.food.loggedDays)}`
  if (masked) return `${head}. Amounts hidden.`
  return r.food.avgKcal === null ? `${head}.` : `${head}, average ${groupDigits(r.food.avgKcal)} kilocalories, estimate.`
}

// ── Workouts (W7) ───────────────────────────────────────────────────────────

/** "3 of 4", "5 of 4" above the goal, "3 workouts" with none. */
export const workoutFigure = (r: WeekReview, masked: boolean): string => {
  const goal = r.goals.workoutsPerWeek
  if (goal === null) return masked ? '• workouts' : plural(r.workouts.count, 'workout', 'workouts')
  return countText(r.workouts.count, goal, masked)
}

/** The card's line: "135 min", "135 min · no weekly goal set", or a first week's start. */
export const workoutCardLine = (r: WeekReview, masked: boolean): string => {
  if (r.state === 'first') return `from ${weekdayShort(r.from)}, when you joined`
  return [healthText(r.workouts.minutes, 'minutes', masked), r.goals.workoutsPerWeek === null ? 'no weekly goal set' : null].filter(Boolean).join(' · ')
}

/** "135 min · about 980 kcal burned · estimate". */
export const workoutDetail = (r: WeekReview, masked: boolean): string => {
  const minutes = healthText(r.workouts.minutes, 'minutes', masked)
  return r.workouts.burnedKcal === null ? minutes : `${minutes} · about ${healthText(r.workouts.burnedKcal, 'kcal', masked)} burned · estimate`
}

/** One dot a workout of the goal, filled for each done; empty when masked (as Today's ring). */
export const goalDots = (r: WeekReview, masked: boolean): boolean[] | null => {
  const goal = r.goals.workoutsPerWeek
  if (!goal) return null
  return Array.from({ length: Math.min(goal, 14) }, (_, i) => !masked && i < r.workouts.count)
}

/** "Mon 21 · 45 min · hard", then " · 6 exercises" when it has any (SNW-120 16.2; a count, so
 *  privacy mode keeps it, as Today's row does). */
export const workoutItemLine = (w: WeekReview['workouts']['items'][number], masked: boolean): string =>
  `${weekdayShort(w.day)} ${dateOf(w.day)} · ${healthText(w.minutes, 'minutes', masked)} · ${w.effort}${w.exercises ? ` · ${exercisesWord(w.exercises)}` : ''}`

// ── Weight (W8) ─────────────────────────────────────────────────────────────

const NO_RECENT = 'no weigh-in in the 4 weeks before'

/** "−0.4 kg"; the weight itself when there's nothing to compare with. */
export const weightFigure = (r: WeekReview, masked: boolean): string => {
  const w = r.weight
  if (w.lastG === null) return 'No weigh-in this week'
  return w.changeG !== null ? healthText(w.changeG, 'weightChange', masked) : healthText(w.lastG, 'weight', masked)
}

/** The card's line: "71.2 kg, since Sun 20 Dec". */
export const weightCardLine = (r: WeekReview, masked: boolean): string | null => {
  const w = r.weight
  if (w.lastG === null) return null
  if (w.changeG !== null && w.previousDay) return masked ? `since ${dayLabel(w.previousDay)}` : `${healthText(w.lastG, 'weight', false)}, since ${dayLabel(w.previousDay)}`
  return w.firstEver ? 'your first weigh-in' : NO_RECENT
}

/** "71.2 kg on Sun 27 Dec, from 71.6 kg on Sun 20 Dec". */
export const weightDetail = (r: WeekReview, masked: boolean): string | null => {
  const w = r.weight
  if (w.lastG === null || !w.lastDay) return null
  const at = `${healthText(w.lastG, 'weight', masked)} on ${dayLabel(w.lastDay)}`
  if (w.changeG !== null && w.previousG !== null && w.previousDay) return `${at}, from ${healthText(w.previousG, 'weight', masked)} on ${dayLabel(w.previousDay)}`
  return `${at}, ${w.firstEver ? 'your first weigh-in' : NO_RECENT}`
}

export const weighInsLine = (n: number): string => `${plural(n, 'weigh-in', 'weigh-ins')} this week`

// ── The rest ────────────────────────────────────────────────────────────────

/** Queued entries from the week still on this phone: named, never added in (W14). Failed ones show in the "didn't sync" row instead. */
export const waitingInWeek = (items: OutboxItem[], r: Pick<WeekReview, 'week'>, timeZone: string): number =>
  items.filter((i) => { if (i.status !== 'queued') return false; const d = itemDay(i, timeZone); return d >= r.week.start && d <= r.week.end }).length

export const waitingLine = (n: number): string =>
  `${plural(n, 'entry', 'entries')} from this week ${n === 1 ? 'is' : 'are'} waiting to sync, so ${n === 1 ? "it isn't" : "they aren't"} counted yet`

export const FOOTNOTE = 'Compared with your goals as they are now. Every kcal figure is an estimate. Editing an entry from this week changes this review too.'

/** Text as VoiceOver should read it: a masked figure is "Hidden", units in words. */
export const spoken = (text: string): string =>
  text
    .replace(/• of •/g, HIDDEN_LABEL)
    .replace(/•+( kcal a day| kcal| kg| min| workouts)?/g, HIDDEN_LABEL)
    .replace(/−/g, 'minus ')
    .replace(/\bkcal\b/g, 'kilocalories')
    .replace(/\bkg\b/g, 'kilograms')
    .replace(/\bmin\b/g, 'minutes')
    .replace(/ · /g, ', ')

/** The card's one VoiceOver summary, from the same builders as its rows. */
export const summaryLabel = (r: WeekReview, today: string, masked: boolean): string => {
  const rows = [
    `Food, ${[foodFigure(r, masked), foodLine(r, masked)].filter(Boolean).join(', ')}, estimate`,
    `Workouts, ${workoutFigure(r, masked)}, ${workoutCardLine(r, masked)}`,
    `Weight, ${[weightFigure(r, masked), weightCardLine(r, masked)].filter(Boolean).join(', ')}`,
  ]
  return spoken(`${weekTitle(r.week.start, today, r.state)}, ${cardRange(r)}. ${rows.join('. ')}.`)
}

/** Most weeks All weeks lists. */
export const MAX_PAST_WEEKS = 52

/** Mondays of the weeks to list, newest first: last week back to the account's first week. */
export const pastWeeks = (today: string, sinceDay: string, max: number = MAX_PAST_WEEKS): string[] => {
  const first = mondayOf(sinceDay)
  const out: string[] = []
  for (let s = lastWeekStart(today); s >= first && out.length < max; s = addDays(s, -7)) out.push(s)
  return out
}

/** A row of the list: "Last week · 21 to 27 Dec", or the dates. */
export const pastWeekLabel = (start: string, today: string): string => {
  const range = rangeText(start, addDays(start, 6))
  return start === lastWeekStart(today) ? `Last week · ${range}` : range
}
