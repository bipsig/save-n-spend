// The Progress tab's weight trend (design 2.7, mockup 07): entries as dots, a 7-entry moving
// average, the target as a rule, three tiles and the VoiceOver sentence. Every figure here is
// a number for the chart or words for a tile, never advice. Pure, so it's tested under node.
import type { WeightMilestones, WeightRange } from '@snack-n-sweat/types'
import { healthText } from '@/lib/format/health'
import { milestoneSpoken } from './milestones'

export const RANGES: { key: WeightRange; label: string; accessibilityLabel: string; words: string; since: string }[] = [
  { key: '1m', label: '1M', accessibilityLabel: '1 month', words: 'last month', since: 'In a month' },
  { key: '3m', label: '3M', accessibilityLabel: '3 months', words: 'last 3 months', since: 'In 3 months' },
  { key: '1y', label: '1Y', accessibilityLabel: '1 year', words: 'last year', since: 'In a year' },
  { key: 'all', label: 'All', accessibilityLabel: 'All time', words: 'all time', since: 'Since the first' },
]

export const weightsPath = (range: WeightRange): string => `/weights?range=${range}`

/** The range Progress opens on. */
export const FIRST_RANGE: WeightRange = '3m'

/** Progress's first read; Today reads the same path for the milestone note. */
export const WEIGHTS_PATH = weightsPath(FIRST_RANGE)

export const rangeFor = (key: WeightRange) => RANGES.find((r) => r.key === key) ?? RANGES[1]

export type Entry = { day: string; weightG: number }

/** The average of each entry and up to `n − 1` before it (entries, not days: a gap doesn't count). */
export const movingAverage = (values: number[], n = 7): number[] =>
  values.map((_, i) => {
    const from = Math.max(0, i - n + 1)
    const window = values.slice(from, i + 1)
    return Math.round(window.reduce((s, v) => s + v, 0) / window.length)
  })

export type TrendStats = {
  latestG: number | null
  /** Latest minus the first in the range; null with fewer than two entries. */
  changeG: number | null
  /** Target minus latest; null with no target or no entry. */
  toTargetG: number | null
}

export const trendStats = (items: Entry[], targetG: number | null): TrendStats => {
  const latest = items.length ? items[items.length - 1].weightG : null
  return {
    latestG: latest,
    changeG: items.length >= 2 && latest !== null ? latest - items[0].weightG : null,
    toTargetG: targetG !== null && latest !== null ? targetG - latest : null,
  }
}

/** The "To target" tile: the distance in kg, or "On target" within 0.05 kg. Masked keeps the unit. */
export const toTargetText = (toTargetG: number, masked: boolean): string =>
  Math.abs(toTargetG) < 50 ? 'On target' : healthText(Math.abs(toTargetG), 'weight', masked)

/** "Weight, last 3 months, chart. 71.4 kg now, down 2.1 kg." */
export const weightSummary = (items: Entry[], range: WeightRange, masked: boolean, milestones?: WeightMilestones): string => {
  const title = `Weight, ${rangeFor(range).words}, chart.`
  if (!items.length) return `${title} No weights yet.`
  // SNW-72: said in both modes; it carries no figure.
  const reached = milestoneSpoken(milestones)
  const tail = reached ? ` ${reached}` : ''
  if (masked) return `${title} Amounts hidden.${tail}`
  const { latestG, changeG } = trendStats(items, null)
  const now = `${healthText(latestG as number, 'weight', false)} now`
  if (changeG === null) return `${title} ${now}.${tail}`
  const change = healthText(changeG, 'weightChange', false)
  const words = change === 'No change' ? 'no change' : `${changeG < 0 ? 'down' : 'up'} ${change.slice(1)}`
  return `${title} ${now}, ${words}.${tail}`
}

const dayNumber = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000

/** Where each entry sits across the plot, by its day (a gap of a week looks like a week). */
export const xPositions = (items: Pick<Entry, 'day'>[], left: number, width: number): number[] => {
  if (items.length === 1) return [left + width / 2]
  const first = dayNumber(items[0].day)
  const span = dayNumber(items[items.length - 1].day) - first || 1
  return items.map((e) => left + ((dayNumber(e.day) - first) / span) * width)
}

/** The entry nearest a touch. */
export const nearestIndex = (xs: number[], x: number): number | null => {
  let best: number | null = null
  xs.forEach((xi, i) => {
    if (best === null || Math.abs(xi - x) < Math.abs(xs[best] - x)) best = i
  })
  return best
}

/** The plot's kg scale: every value and the target inside, half a kilo of room, ticks on whole kilos. */
export const weightScale = (values: number[], targetG: number | null): { lo: number; hi: number; ticks: number[] } => {
  const all = targetG !== null ? [...values, targetG] : values
  const lo = Math.floor((Math.min(...all) - 500) / 1000) * 1000
  const hi = Math.ceil((Math.max(...all) + 500) / 1000) * 1000
  const step = Math.max(1000, Math.ceil((hi - lo) / 3 / 1000) * 1000)
  const ticks: number[] = []
  for (let t = lo; t <= hi; t += step) ticks.push(t)
  return { lo, hi: Math.max(hi, lo + step), ticks }
}
