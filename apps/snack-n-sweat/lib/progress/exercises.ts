// Progress's Exercises view and an exercise's page (SNW-120 10, mockup history-options.html,
// option B): the list of what you've logged with each best set, a range, Best set or Volume, two
// tiles, a point or a bar per session, the VoiceOver sentence and the sessions. Facts only: no
// estimated max, no trend arrow, no "up 10%". Pure, so it's tested under node.
import type { ExerciseHistory, ExerciseMeasure, ExerciseSession, ExerciseSet, ExerciseStat, Page, Workout } from '@snack-n-sweat/types'
import { normalizeName } from '@/lib/api/data/findFood'
import { addDays, dayCount, dayMonth } from '@/lib/days'
import { groupDigits, healthText, HIDDEN_LABEL, kgSpoken, timeSpoken } from '@/lib/format/health'
import { setText, shortDay } from '@/lib/workout/exercises'
import type { ProgressView } from '@/store/settings'

// Where the view shows.

const VIEWS: { key: ProgressView; label: string }[] = [
  { key: 'days', label: 'Days' },
  { key: 'weight', label: 'Weight' },
  { key: 'nutrients', label: 'Nutrients' },
  { key: 'exercises', label: 'Exercises' },
]

/** Progress's segments: Exercises only once an exercise has been logged (E20), so a new account sees three. */
export const progressViews = (hasExercises: boolean) => VIEWS.filter((v) => hasExercises || v.key !== 'exercises')

/** True when Exercises is a segment. While the stats are still on their way it stays as it was
 *  left, so a phone that opens on Exercises doesn't flash Days first. */
export const hasExercisesView = (stats: ExerciseStat[] | undefined, view: ProgressView): boolean =>
  stats === undefined ? view === 'exercises' : stats.length > 0

/** The view to draw: a remembered Exercises with no exercise any more (another account, its workouts removed) reads as Days. */
export const shownView = (view: ProgressView, hasExercises: boolean): ProgressView => (view === 'exercises' && !hasExercises ? 'days' : view)

// "Nutrients" and "Exercises", the longest labels, are about 66 pt wide in bold at the default
// size (measured on an SE, SNW-120); 70 leaves room. 85 was set for three segments and made four
// read as chips on an SE at the default size.
const VIEW_LABEL_W = 70

/** True when the views can't hold their labels as segments: a chip row wraps instead. A segment
 *  is its share of the screen less the margins and the track's padding. */
export const viewsAsChips = (fontScale: number, width: number, views: number): boolean =>
  Math.min(fontScale, 2) * VIEW_LABEL_W > (width - 48) / views - 8

// The list.

/** Over this many, the list gets a search field. */
export const SEARCH_FROM = 12

/** Newest first; a search keeps only the names that hold it (the same `normalizeName` as the picker). */
export const exerciseList = (stats: ExerciseStat[], query = ''): ExerciseStat[] => {
  const q = normalizeName(query)
  const rows = q ? stats.filter((s) => normalizeName(s.name).includes(q) || normalizeName(s.name).replace(/ /g, '').includes(q.replace(/ /g, ''))) : stats
  return rows.map((s, i) => ({ s, i })).sort((a, b) => (a.s.lastDay < b.s.lastDay ? 1 : a.s.lastDay > b.s.lastDay ? -1 : a.i - b.i)).map((x) => x.s)
}

const sessionsWord = (n: number): string => `${groupDigits(n)} ${n === 1 ? 'session' : 'sessions'}`

/** "5 Oct", and "5 Apr 2024" for a day outside today's year. */
export const withYear = (day: string, today: string): string => (day.slice(0, 4) === today.slice(0, 4) ? dayMonth(day) : `${dayMonth(day)} ${day.slice(0, 4)}`)

/** "Mon 28 Dec", and "Fri 5 Apr 2024" for a day outside today's year, so 1Y and All can't show two "Fri 5 Apr". */
export const dayWithYear = (day: string, today: string): string => (day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : `${shortDay(day)} ${day.slice(0, 4)}`)

/** "Mon 28 Dec · 14 sessions", and "· yours" for your own. */
export const listSub = (s: Pick<ExerciseStat, 'key' | 'lastDay' | 'sessions'>, today: string): string =>
  `${dayWithYear(s.lastDay, today)} · ${sessionsWord(s.sessions)}${s.key.startsWith('m:') ? ' · yours' : ''}`

/** A best set: "50 kg × 8", "32 reps", "2:10". Masked, the figures are dots and the units stay. */
export const bestSetText = (measure: ExerciseMeasure, best: ExerciseSet | null, masked: boolean): string => {
  if (!best) return '—'
  if (measure === 'weight') return `${healthText(best.weightG ?? 0, 'lift', masked)} × ${healthText(best.reps ?? 0, 'reps', masked)}`
  if (measure === 'reps') return `${healthText(best.reps ?? 0, 'reps', masked)} reps`
  return healthText(best.seconds ?? 0, 'seconds', masked)
}

/** What VoiceOver reads for a best set: "50 kilograms for 8 reps", "32 reps", "2 minutes 10 seconds". */
export const bestSetSpoken = (measure: ExerciseMeasure, best: ExerciseSet | null, masked: boolean): string => {
  if (!best) return 'no best set without added weight'
  if (masked) return HIDDEN_LABEL
  if (measure === 'weight') return `${kgSpoken(best.weightG ?? 0)} for ${best.reps} ${best.reps === 1 ? 'rep' : 'reps'}`
  if (measure === 'reps') return `${best.reps} ${best.reps === 1 ? 'rep' : 'reps'}`
  return timeSpoken(best.seconds ?? 0)
}

/** A list row for VoiceOver: "Bench press, Mon 28 Dec · 14 sessions, best 50 kilograms for 8 reps". */
export const listRowSpoken = (s: ExerciseStat, masked: boolean, today: string): string => `${s.name}, ${listSub(s, today)}, best ${bestSetSpoken(s.measure, s.best, masked)}`

// An exercise's page: range and reads.

export type ExerciseRange = '3m' | '1y' | 'all'
export type ExerciseMetric = 'best' | 'volume'

export const EXERCISE_RANGES: { key: ExerciseRange; label: string; accessibilityLabel: string; words: string }[] = [
  { key: '3m', label: '3M', accessibilityLabel: '3 months', words: 'last 3 months' },
  { key: '1y', label: '1Y', accessibilityLabel: '1 year', words: 'last year' },
  { key: 'all', label: 'All', accessibilityLabel: 'All time', words: 'all time' },
]

export const METRICS: { key: ExerciseMetric; label: string }[] = [
  { key: 'best', label: 'Best set' },
  { key: 'volume', label: 'Volume' },
]

/** snw-api's history cap: `to` − `from` under 1,830 days. */
const MAX_SPAN = 1_829

/** The days a range reads, both counted. All starts at the first session, at most 5 years back. */
export const historyRange = (range: ExerciseRange, today: string, firstDay: string | null): { from: string; to: string } => {
  const floor = addDays(today, -MAX_SPAN)
  if (range === '3m') return { from: addDays(today, -91), to: today }
  if (range === '1y') return { from: addDays(today, -364), to: today }
  return { from: firstDay && firstDay > floor ? firstDay : floor, to: today }
}

export const historyPath = (key: string, r: { from: string; to: string }): string =>
  `/exercises/${encodeURIComponent(key)}/history?from=${r.from}&to=${r.to}`

/** The chart's place when the range holds no session. */
export const noSessionsText = (range: ExerciseRange): string =>
  range === '3m' ? 'No sessions in the last 3 months.' : range === '1y' ? 'No sessions in the last year.' : 'No sessions yet.'

/** The Sessions tile's line: "in 3 months", "in a year", "since 5 Oct". When the server cut the
 *  history at its newest 2,000, the count runs from the oldest session shown, not the range's start. */
export const sessionsSub = (range: ExerciseRange, from: string, today: string, oldestShown: string | null = null): string =>
  oldestShown ? `since ${withYear(oldestShown, today)}` : range === '3m' ? 'in 3 months' : range === '1y' ? 'in a year' : `since ${withYear(from, today)}`

/** The Best set tile's line: the day of the best, or why there's none. `sessions` counts all time. */
export const bestSub = (bestDay: string | null, sessions: number, today: string): string =>
  bestDay ? dayWithYear(bestDay, today) : sessions === 0 ? 'No sessions yet' : 'none without added weight'

/** The Best set tile for VoiceOver: "Best set, 50 kilograms for 8 reps, Mon 21 Dec", or "Best set, no sessions yet". */
export const bestTileSpoken = (measure: ExerciseMeasure, best: ExerciseSet | null, bestDay: string | null, sessions: number, masked: boolean, today: string): string =>
  !best && sessions === 0 ? 'Best set, no sessions yet' : `Best set, ${bestSetSpoken(measure, best, masked)}${bestDay ? `, ${dayWithYear(bestDay, today)}` : ''}`

// The chart.

export type Point = { day: string; workoutId: string; value: number; set: ExerciseSet | null }

/** Oldest first, one per session: the best set's weight, reps or time, or the session's volume.
 *  For Best set, a session whose every set carried added weight has no point (it has no best). */
export const chartPoints = (sessions: ExerciseSession[], measure: ExerciseMeasure, metric: ExerciseMetric): Point[] =>
  [...sessions].reverse().flatMap((s) => {
    if (metric === 'volume') return [{ day: s.day, workoutId: s.workoutId, value: s.volume, set: s.best }]
    if (!s.best) return []
    const value = measure === 'weight' ? s.best.weightG ?? 0 : measure === 'reps' ? s.best.reps ?? 0 : s.best.seconds ?? 0
    return [{ day: s.day, workoutId: s.workoutId, value, set: s.best }]
  })

/** A volume: "2,340 kg", "180 reps", "6:40". "—" when no set counted toward it (every set had
 *  added weight, so there is no best set either), as the best set reads (SNW-173). */
export const volumeText = (measure: ExerciseMeasure, volume: number, best: ExerciseSet | null, masked: boolean): string => {
  if (!best) return '—'
  return measure === 'weight' ? healthText(volume, 'liftVolume', masked) : measure === 'reps' ? `${healthText(volume, 'reps', masked)} reps` : healthText(volume, 'seconds', masked)
}

/** The tooltip's figure: the whole best set, or the volume. */
export const pointText = (measure: ExerciseMeasure, metric: ExerciseMetric, p: Point, masked: boolean): string =>
  metric === 'volume' ? volumeText(measure, p.value, p.set, masked) : bestSetText(measure, p.set, masked)

/** An axis label: "50 kg", "30", "2:00"; volume "2,000 kg". Masked "•• kg", "••". */
export const tickText = (measure: ExerciseMeasure, metric: ExerciseMetric, v: number, masked: boolean): string => {
  if (measure === 'weight') return healthText(v, metric === 'volume' ? 'liftVolume' : 'lift', masked)
  return healthText(v, measure === 'reps' ? 'reps' : 'seconds', masked)
}

// Steps an axis can take, in the unit stored: grams (lifts, and rep·grams for volume), reps, seconds.
const STEPS: Record<ExerciseMeasure, number[]> = {
  weight: [500, 1_000, 2_500, 5_000, 10_000, 20_000, 25_000, 50_000, 100_000],
  reps: [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1_000],
  time: [5, 10, 15, 30, 60, 120, 300, 600, 900, 1_800, 3_600],
}

const stepFor = (measure: ExerciseMeasure, metric: ExerciseMetric, raw: number): number => {
  const steps = measure === 'weight' && metric === 'volume' ? STEPS.weight.map((s) => s * 100) : STEPS[measure]
  const fit = steps.find((s) => s >= raw)
  if (fit) return fit
  // Past the table: 1, 2 or 5 of the next power of ten.
  const p = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) as number
}

export type Scale = { lo: number; hi: number; ticks: number[] }

/** The axis: whole steps, at most about four lines. Bars start at 0; a line starts a step under its lowest. */
export const exerciseScale = (values: number[], measure: ExerciseMeasure, metric: ExerciseMetric): Scale => {
  const max = Math.max(0, ...values)
  const min = metric === 'volume' ? 0 : Math.min(...values)
  const step = stepFor(measure, metric, Math.max(1, (max - min) / 3))
  const lo = metric === 'volume' ? 0 : Math.max(0, Math.floor(min / step) * step - (min % step === 0 ? step : 0))
  const hi = Math.max(lo + step, Math.ceil(max / step) * step)
  const ticks: number[] = []
  for (let t = lo; t <= hi; t += step) ticks.push(t)
  return { lo, hi, ticks }
}

export type ChartModel = { scale: Scale; ticks: { value: number; label: string }[]; values: number[] }

/** What the chart draws. Privacy mode masks only the labels: the scale and the values, and so the
 *  shape, are the same either way (as the weight chart). */
export const chartModel = (points: Point[], measure: ExerciseMeasure, metric: ExerciseMetric, masked: boolean): ChartModel => {
  const values = points.map((p) => p.value)
  const scale = exerciseScale(values, measure, metric)
  return { scale, values, ticks: scale.ticks.map((t) => ({ value: t, label: tickText(measure, metric, t, masked) })) }
}

/** The days under the chart: the first, the middle by date and the last, each with its year when
 *  it isn't today's, so "18 Aug" in the middle of an All range can't read as the first label's year. */
export const axisDays = (points: Pick<Point, 'day'>[], today: string): string[] => {
  if (!points.length) return []
  const first = points[0].day
  const last = points[points.length - 1].day
  const middle = addDays(first, Math.round((dayCount(first, last) - 1) / 2))
  return [first, ...(points.length > 2 ? [middle] : []), ...(points.length > 1 ? [last] : [])].map((d) => withYear(d, today))
}

const longDay = (day: string, today: string): string => {
  const d = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  return day.slice(0, 4) === today.slice(0, 4) ? d : `${d} ${day.slice(0, 4)}`
}

const volumeSpoken = (measure: ExerciseMeasure, v: number): string =>
  measure === 'weight' ? `${groupDigits(Math.round(v / 1000))} kilograms` : measure === 'reps' ? `${groupDigits(v)} ${v === 1 ? 'rep' : 'reps'}` : timeSpoken(v)

/** VoiceOver's word for the "—" volume, as 'no best set without added weight'. */
const NO_VOLUME_SPOKEN = 'no volume without added weight'

/**
 * The chart's VoiceOver sentence (design 10.2): "Bench press, last 3 months, 14 sessions, best
 * set 50 kilograms for 8 reps on 21 December". Best set is over all time, as its tile is; Volume
 * names the session with the most. Privacy mode says the counts and hides the amounts.
 */
export const exerciseSummary = (
  h: Pick<ExerciseHistory, 'name' | 'measure' | 'sessions' | 'best' | 'bestDay'>,
  range: ExerciseRange,
  metric: ExerciseMetric,
  today: string,
  masked: boolean,
): string => {
  const words = EXERCISE_RANGES.find((r) => r.key === range)?.words ?? ''
  const n = h.sessions.length
  if (!n) return `${h.name}, ${words}, no sessions.`
  const head = `${h.name}, ${words}, ${sessionsWord(n)}`
  if (masked) return `${head}, amounts hidden.`
  if (metric === 'volume') {
    const top = h.sessions.reduce((a, b) => (b.volume > a.volume ? b : a))
    if (!top.best) return `${head}, ${NO_VOLUME_SPOKEN}.`
    return `${head}, most volume ${volumeSpoken(h.measure, top.volume)} on ${longDay(top.day, today)}.`
  }
  if (!h.best || !h.bestDay) return `${head}, no best set without added weight.`
  return `${head}, best set ${bestSetSpoken(h.measure, h.best, false)} on ${longDay(h.bestDay, today)}.`
}

// The sessions list.

const sameSet = (a: ExerciseSet, b: ExerciseSet | null): boolean =>
  !!b && a.reps === b.reps && a.weightG === b.weightG && a.seconds === b.seconds

/** A session's sets in one line, as parts, the best one marked to be drawn bold: 40 × 12 · 45 × 10 · **50 × 8**. */
export const sessionParts = (measure: ExerciseMeasure, s: Pick<ExerciseSession, 'sets' | 'best'>, masked: boolean): { text: string; best: boolean }[] => {
  const at = s.sets.findIndex((x) => sameSet(x, s.best))
  return s.sets.map((x, i) => ({ text: setText(measure, x, masked), best: i === at }))
}

/** "2,340 kg volume"; reps and time have no weight, so "48 reps in all", "6:40 in all". "—" when no set counted. */
export const sessionVolumeText = (measure: ExerciseMeasure, volume: number, best: ExerciseSet | null, masked: boolean): string =>
  best ? `${volumeText(measure, volume, best, masked)} ${measure === 'weight' ? 'volume' : 'in all'}` : '—'

/** A session row for VoiceOver: "Mon 28 Dec, 3 sets, best 50 kilograms for 8 reps, 2,340 kilograms volume". */
export const sessionSpoken = (measure: ExerciseMeasure, s: ExerciseSession, masked: boolean, today: string): string => {
  const sets = `${s.sets.length} ${s.sets.length === 1 ? 'set' : 'sets'}`
  if (masked) return `${dayWithYear(s.day, today)}, ${sets}, amounts hidden`
  const volume = !s.best ? NO_VOLUME_SPOKEN : measure === 'weight' ? `${volumeSpoken(measure, s.volume)} volume` : `${volumeSpoken(measure, s.volume)} in all`
  return `${dayWithYear(s.day, today)}, ${sets}, best ${bestSetSpoken(measure, s.best, false)}, ${volume}`
}

// Opening a session's workout.

/** The day's workouts, where the session's workout is found by id (there is no read of one workout). */
export const sessionDayPath = (s: Pick<ExerciseSession, 'day'>): string => `/workouts?from=${s.day}&to=${s.day}`

export const GONE = "This workout isn't there any more. Pull down to refresh."

/**
 * A tap on a session: read that day's workouts, hand the one with the session's id to the workout
 * screen and open it, as Today's and the day screen's rows do. Returns what to say when it can't.
 */
export const openSession = async (
  s: Pick<ExerciseSession, 'day' | 'workoutId'>,
  deps: { get: (path: string) => Promise<Page<Workout>>; open: (w: Workout) => void; push: (path: '/workout-entry') => void },
): Promise<string | null> => {
  const page = await deps.get(sessionDayPath(s))
  const workout = page.items.find((w) => w._id === s.workoutId)
  if (!workout) return GONE
  deps.open(workout)
  deps.push('/workout-entry')
  return null
}
