// A nutrient over a range of days (SNW-67 design 8, 9.3, 10.1, 10.3): the one averaging rule the
// nutrient's page, Progress, the weekly review and the PDF all use, so each prints the same
// figure for the same days. Pure, so it's tested under node.
//
// Q9: a day counts in a nutrient's average only when every meal that day has it (in `n`, not in
// `miss`). A day with a rough guess, an edited figure or a meal from before nutrients doesn't
// count, and the average always says how many days did.
import type { NutrientDay, NutrientKey, NutrientMiss, Nutrients, NutrientTopReply, TargetKind, TargetKinds, WeekReview } from '@snack-n-sweat/types'
import { addDays, dayCount, dayMonth } from '@/lib/days'
import { HIDDEN_LABEL, nutrientAmount, nutrientSpoken, nutrientText } from '@/lib/format/health'
import { dayHeading } from '@/lib/today'
import { rangeText } from '@/lib/weekReview'
import { ALWAYS_SHOWN, DEFAULT_KIND, isNutrientKey, midName, NUTRIENT, NUTRIENT_KEYS } from './list'
import { kindOf } from './targets'

/** A day's figures as GET /nutrients/days, the weekly review and the PDF report all carry them. */
export type DayFigures = Pick<NutrientDay, 'day' | 'n' | 'miss'>

export type NutrientRange = '1w' | '1m' | '3m' | '1y'

/** The nutrient page's ranges, each ending today. */
export const NUTRIENT_RANGES: { key: NutrientRange; label: string; accessibilityLabel: string; days: number }[] = [
  { key: '1w', label: '1W', accessibilityLabel: '1 week', days: 7 },
  { key: '1m', label: '1M', accessibilityLabel: '1 month', days: 30 },
  { key: '3m', label: '3M', accessibilityLabel: '3 months', days: 91 },
  { key: '1y', label: '1Y', accessibilityLabel: '1 year', days: 365 },
]

/** Progress's Nutrients section shows the last 30 days, as the 1M range. */
export const PROGRESS_RANGE: NutrientRange = '1m'

export const isNutrientRange = (s: unknown): s is NutrientRange => NUTRIENT_RANGES.some((r) => r.key === s)

/** Both ends counted, ending today. */
export const rangeOf = (range: NutrientRange, today: string): { from: string; to: string } =>
  ({ from: addDays(today, -((NUTRIENT_RANGES.find((r) => r.key === range)?.days ?? 30) - 1)), to: today })

export const nutrientDaysPath = (r: { from: string; to: string }): string => `/nutrients/days?from=${r.from}&to=${r.to}`
export const nutrientTopPath = (key: NutrientKey, r: { from: string; to: string }): string => `/nutrients/top?key=${key}&from=${r.from}&to=${r.to}`

/** The days an average is "of": the range, but from the day the account was made when that is
 *  later, unless the account has older days (a restore brings them). */
export const countedDays = (r: { from: string; to: string }, sinceDay: string | null, days: Pick<NutrientDay, 'day'>[]): number => {
  const first = days.length ? days[0].day : r.to
  const start = sinceDay && sinceDay > r.from ? (first < sinceDay ? first : sinceDay) : r.from
  return start > r.to ? 1 : dayCount(start, r.to)
}

/** "1 to 30 Dec"; with the years when they differ, as a 1Y range: "31 Dec 2025 to 30 Dec 2026". */
export const rangeWords = (from: string, to: string): string =>
  from.slice(0, 4) === to.slice(0, 4) ? rangeText(from, to) : `${dayMonth(from)} ${from.slice(0, 4)} to ${dayMonth(to)} ${to.slice(0, 4)}`

/** The chart's first axis label: "1 Dec", or "31 Dec 2025" when the range ends in another year. */
export const axisStart = (from: string, to: string): string => (from.slice(0, 4) === to.slice(0, 4) ? dayMonth(from) : `${dayMonth(from)} ${from.slice(0, 4)}`)

/** Every meal that day has the nutrient. */
export const fullyTracked = (d: Pick<DayFigures, 'n' | 'miss'>, key: NutrientKey): boolean => d.n[key] !== undefined && !d.miss[key]

export type Average = {
  /** In 1/1000 of the unit, rounded; null when no day counts. */
  value: number | null
  /** Days that count. */
  tracked: number
  /** Days the average is "of". */
  of: number
}

/** The average a day over the fully tracked days only (Q9). */
export const nutrientAverage = (days: Pick<DayFigures, 'n' | 'miss'>[], key: NutrientKey, of: number): Average => {
  const counted = days.filter((d) => fullyTracked(d, key))
  const sum = counted.reduce((s, d) => s + (d.n[key] as number), 0)
  return { value: counted.length ? Math.round(sum / counted.length) : null, tracked: counted.length, of: Math.max(of, counted.length) }
}

/** "74 g a day"; "No tracked days"; masked "•• g a day". */
export const averageText = (a: Average, key: NutrientKey, masked: boolean): string =>
  a.value === null ? 'No tracked days' : `${nutrientText(a.value, NUTRIENT[key], masked)} a day`

/** "18 of 30 days tracked". A count of days, not a figure, so privacy mode leaves it. */
export const trackedLine = (a: Pick<Average, 'tracked' | 'of'>): string => `${a.tracked} of ${a.of} ${a.of === 1 ? 'day' : 'days'} tracked`

/** The help line under every average. */
export const AVERAGE_HELP = "Days with a rough guess, an edited figure or a meal from before 0.3.0 aren't in the average."

export type ChartDay = {
  day: string
  /** tracked: every meal has it. partly: "at least" the value. untracked: meals, none with it. none: no meal. */
  kind: 'tracked' | 'partly' | 'untracked' | 'none'
  value: number
}

/** Every day from `from` to `to`, oldest first, as the chart draws it. */
export const chartDays = (days: DayFigures[], key: NutrientKey, r: { from: string; to: string }): ChartDay[] => {
  const byDay = new Map(days.map((d) => [d.day, d]))
  const out: ChartDay[] = []
  for (let i = 0, n = dayCount(r.from, r.to); i < n; i++) {
    const day = addDays(r.from, i)
    const d = byDay.get(day)
    const v = d?.n[key]
    if (!d) out.push({ day, kind: 'none', value: 0 })
    else if (v === undefined) out.push({ day, kind: 'untracked', value: 0 })
    else out.push({ day, kind: d.miss[key] ? 'partly' : 'tracked', value: v })
  }
  return out
}

/** The touched day's tooltip line: "110 g", "at least 42 g", "Not tracked", "Nothing logged". */
export const chartDayText = (d: ChartDay, key: NutrientKey, masked: boolean): string => {
  if (d.kind === 'none') return 'Nothing logged'
  if (d.kind === 'untracked') return 'Not tracked'
  return nutrientText(d.value, NUTRIENT[key], masked, d.kind === 'partly')
}

export const chartDayTitle = (d: Pick<ChartDay, 'day'>): string => dayHeading(d.day)

/** What VoiceOver reads in place of the chart. */
export const chartSummary = (key: NutrientKey, r: { from: string; to: string }, a: Average, target: number | undefined, masked: boolean, kind: TargetKind = DEFAULT_KIND[key]): string => {
  const info = NUTRIENT[key]
  const head = `${info.name}, ${rangeWords(r.from, r.to)}`
  if (masked) return `${head}, ${HIDDEN_LABEL}, ${trackedLine(a)}`
  const avg = a.value === null ? 'no tracked days' : `average ${nutrientSpoken(a.value, info, false)} a day over ${trackedLine(a)}`
  return `${head}, ${avg}${target === undefined ? '' : `, ${kindTargetSpoken(kind)} ${nutrientSpoken(target, info, false)}`}`
}

/** VoiceOver's words before a target's number (SNW-113): "target to reach", "limit". */
const kindTargetSpoken = (kind: TargetKind): string => (kind === 'reach' ? 'target to reach' : 'limit')

/** The chip a Progress link asks for (`view=nutrients&key=fib`), or null. */
export const linkedChip = (view: string | undefined, key: string | undefined): NutrientKey | null =>
  view === 'nutrients' && isNutrientKey(key) ? key : null

/** A link's ask, stamped so the same key asked again still moves the chip. */
export type ChipAsk = { key: NutrientKey; at: number }

/** The chip shown: the newer of the person's own tap and a link's ask, so a link lands on its
 *  chip even with Nutrients already open (review S4), and a tap after it still moves it. Protein
 *  when neither is set or among the chips. */
export const chipOf = (keys: NutrientKey[], pick: ChipAsk | null, ask: ChipAsk | null): NutrientKey => {
  const latest = pick && ask ? (ask.at >= pick.at ? ask : pick) : pick ?? ask
  return latest && keys.includes(latest.key) ? latest.key : 'prot'
}

/** A label on the chart's target or average rule: "Target 120 g"; masked "Target •• g". */
export const ruleLabel = (word: string, v: number, key: NutrientKey, masked: boolean): string => `${word} ${nutrientText(v, NUTRIENT[key], masked)}`

/** Progress's chips (design 9.3): protein first, then the nutrients with a target, then the rest of Main. */
export const progressKeys = (targets: Nutrients): NutrientKey[] => {
  const main = NUTRIENT_KEYS.filter((k) => NUTRIENT[k].tier === 1)
  return [...new Set<NutrientKey>(['prot', ...NUTRIENT_KEYS.filter((k) => targets[k] !== undefined), ...main])]
}

/** Progress's link to the page: "See protein", "See Vitamin B12". */
export const seeLine = (key: NutrientKey): string => `See ${midName(NUTRIENT[key])}`

/** One "Most from" row's figure; masked "•• g". */
export const topAmount = (item: NutrientTopReply['items'][number], key: NutrientKey, masked: boolean): string => nutrientText(item.amount, NUTRIENT[key], masked)

/** "14 times", "once". */
export const timesText = (n: number): string => (n === 1 ? 'once' : `${n} times`)

// ── The weekly review's block (design 10.1) ────────────────────────────────

/** Fewer tracked days than this and the review gives no average for a nutrient. */
export const WEEK_MIN_TRACKED = 3

export const NOT_ENOUGH_WEEK = 'Not enough tracked days this week'

export type WeekNutrientRow = { key: NutrientKey; name: string; enough: boolean; value: string; line: string; target: string | null; label: string }

/** The nutrients with a target, or protein, carbs and fat when none is set, each averaged over
 *  the week's days from the first day with history (`sinceDay`, as the page counts, SNW-105). No
 *  comparison words and no arrows. Null from a server before it. */
export const weekNutrients = (r: Pick<WeekReview, 'nutrients' | 'from' | 'week'>, masked: boolean, sinceDay: string | null, sessionKinds?: TargetKinds): { rows: WeekNutrientRow[]; enough: boolean } | null => {
  if (!r.nutrients) return null
  const { days, targets } = r.nutrients
  const kinds = r.nutrients.targetKinds ?? sessionKinds
  const of = countedDays({ from: r.from, to: r.week.end }, sinceDay, days)
  const set = NUTRIENT_KEYS.filter((k) => targets[k] !== undefined)
  const rows = (set.length ? set : [...ALWAYS_SHOWN]).map((key): WeekNutrientRow => {
    const info = NUTRIENT[key]
    const a = nutrientAverage(days, key, of)
    const enough = a.tracked >= WEEK_MIN_TRACKED && a.value !== null
    const target = targets[key]
    const kind = kindOf(key, kinds)
    const targetWords = target === undefined ? null : `${kind} ${nutrientText(target, info, masked)}`
    const value = enough ? `Average ${averageText(a, key, masked)}` : 'Not enough tracked days'
    const spokenValue = enough ? (masked ? HIDDEN_LABEL : `average ${nutrientSpoken(a.value as number, info, false)} a day`) : 'not enough tracked days'
    const spokenTarget = target === undefined ? '' : `, ${kindTargetSpoken(kind)} ${masked ? HIDDEN_LABEL : nutrientSpoken(target, info, false)}`
    return { key, name: info.name, enough, value, line: trackedLine(a), target: targetWords, label: `${info.name}, ${spokenValue}, ${trackedLine(a)}${spokenTarget}` }
  })
  return { rows, enough: rows.some((row) => row.enough) }
}

// ── The PDF (design 10.3) ───────────────────────────────────────────────────

/** A PDF figure, never masked: the file is the user's own. "62.4 g". */
export const pdfAmount = (v: number, key: NutrientKey): string => nutrientText(v, NUTRIENT[key], false)

/** A day table cell: "42", "≥ 42" for partly tracked, "—" for not tracked or no meal. In grams. */
export const pdfDayCell = (d: { n: Nutrients; miss: NutrientMiss } | null | undefined, key: NutrientKey): string => {
  const v = d?.n[key]
  if (v === undefined) return '—'
  const amount = nutrientAmount(v, NUTRIENT[key].digits)
  return d?.miss[key] ? `≥ ${amount}` : amount
}
