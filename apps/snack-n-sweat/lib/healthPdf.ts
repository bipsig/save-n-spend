// The PDF report (SNW-60, rulings Q18 and Q19): one read of GET /export/report, laid out as fixed
// sections: summary figures, the weight chart (a switch), the day table, nutrients (a switch,
// SNW-67 design 10.3), exercises (a switch, SNW-120 16.3) and every meal (a switch). Figures are never masked here: the file is the
// user's own, as the JSON and CSV are. Every kcal figure says it is an estimate. The nutrient
// averages use the app's one rule (lib/nutrients/average.ts) over GET /nutrients/days's days.
// Pure, so it's tested under node.
import type { NutrientKey } from '@snack-n-sweat/types'
import type { HealthReport, ReportDay, ReportExercise, ReportMeal, ReportSize } from '@/lib/api/contract'
import { addDays, dayCount } from './days'
import { clockText, groupDigits, healthText, liftKg } from './format/health'
import { ALWAYS_SHOWN, NUTRIENT, NUTRIENT_KEYS } from './nutrients/list'
import { countedDays, nutrientAverage, pdfAmount, pdfDayCell, trackedLine, type DayFigures } from './nutrients/average'
import { figureCard, figureRow, htmlEscape, pdfDocument, PDF_COLORS, table } from './pdfShell'
import { movingAverage, weightScale } from './progress/weightTrend'
import { SLOT_LABEL, timeIn } from './today'

export type PdfPeriod = '7d' | '30d' | '3m' | 'year'

export const PDF_PERIODS: { key: PdfPeriod; label: string }[] = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '3m', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
]

/** Both ends inclusive, in the account's days: the last 7, 30 or 91 days, or 1 Jan to today. */
export const periodRange = (period: PdfPeriod, today: string): { from: string; to: string } => {
  switch (period) {
    case '7d': return { from: addDays(today, -6), to: today }
    case '30d': return { from: addDays(today, -29), to: today }
    case '3m': return { from: addDays(today, -90), to: today }
    case 'year': return { from: `${today.slice(0, 4)}-01-01`, to: today }
  }
}

export const daysIn = (r: { from: string; to: string }): number => dayCount(r.from, r.to)

export const PDF_SOURCES = 'Food figures: USDA FoodData Central and Snack n Sweat recipe estimates. Calories burned: 2024 Adult Compendium of Physical Activities. All figures are estimates.'
/** The sources line with the Exercises section in, as the CSV's footer names the list. */
export const PDF_SOURCES_WITH_EXERCISES = 'Food figures: USDA FoodData Central and Snack n Sweat recipe estimates. Calories burned: 2024 Adult Compendium of Physical Activities. Exercise list: Snack n Sweat\'s own. All figures are estimates.'
export const PDF_TARGET_NOTE = 'Target: your current daily goal.'
export const PDF_NUTRIENT_NOTE = 'Nutrients: a day counts in an average only when every meal that day has that nutrient. ≥ means at least: part of that day isn\'t tracked. — means not tracked or nothing logged.'

// The page, in points, as expo-print lays it out on A4 (measured from the phone's PDFs): the day
// table, then every meal, each meal kept whole on a page (page-break-inside: avoid).
const PAGE = 785
/** Text stops a little above the bottom margin: a meal or the footer that would end below it moves on. */
const BOTTOM = 770
const ROW = 21.4
const ROWS_FIRST_PAGE = 17
const ROWS_FIRST_PAGE_NO_CHART = 25
const ROWS_PER_PAGE = 36
/** From the last table row to the first meal: the Every meal heading and the first day's. */
const MEALS_HEAD = 53.7
/** A row of three figure cards is about three table rows tall (79 px at 0.817 pt a px). */
const CARD_ROW = 3
/** The summary's six cards, two rows: what ROWS_FIRST_PAGE was measured with. */
const SUMMARY_CARDS = 6
/** The Nutrients section's heading and its table's head. */
const NUTRIENTS_HEAD = 55
const DAY_HEAD = 14.4
const LINE = 12
const MEAL_PAD = 7.2
const FOOTER = 42
/** Characters of an item line that fit across the page, allowing for where the words wrap. */
const LINE_CHARS = 85

/** What else the first page and the Nutrients section hold. `cards` is the nutrient cards (3,
 *  plus one per other nutrient with a target); `nutrients` the Nutrients section's rows, or 0
 *  with the switch off; `exercises` the Exercises table's rows, 0 or left out with it off. */
export type PdfLayout = { cards: number; nutrients: number; exercises?: number }

/** The nutrient cards with no targets, and the Nutrients section off. */
export const NO_EXTRAS: PdfLayout = { cards: ALWAYS_SHOWN.length, nutrients: 0 }

/** How many pages the PDF prints: the table for `days` days, the Nutrients section's rows, then,
 *  when `size` is given, every meal it counts. Lays the meals out as the page does, so a heavy
 *  day of long meals counts. */
export const pageEstimate = (days: number, chart: boolean, size: ReportSize | null = null, layout: PdfLayout = NO_EXTRAS): number => {
  const cardRows = Math.ceil((SUMMARY_CARDS + layout.cards) / 3) - SUMMARY_CARDS / 3
  const first = (chart ? ROWS_FIRST_PAGE : ROWS_FIRST_PAGE_NO_CHART) - cardRows * CARD_ROW
  const rest = Math.max(0, days - first)
  let pages = 1 + Math.ceil(rest / ROWS_PER_PAGE)
  let y = rest ? (rest % ROWS_PER_PAGE || ROWS_PER_PAGE) * ROW : PAGE - (first - days) * ROW
  // The Nutrients and Exercises sections: a heading and a table head, then one row a line.
  for (const rows of [layout.nutrients, layout.exercises ?? 0]) {
    if (rows <= 0) continue
    y += NUTRIENTS_HEAD
    for (let i = 0; i < rows; i++) {
      if (y + ROW > BOTTOM) { pages++; y = ROW }
      y += ROW
    }
  }
  if (size) y += MEALS_HEAD
  size?.days.forEach((day, i) => {
    if (i) y += DAY_HEAD
    for (const chars of day.itemChars) {
      const h = MEAL_PAD + LINE * (1 + Math.max(1, Math.ceil(chars / LINE_CHARS)))
      if (y + h > BOTTOM) { pages++; y = 0 }
      y += h
    }
  })
  // The sources footer, which runs onto a page of its own when the last meal fills one.
  return y + FOOTER > BOTTOM ? pages + 1 : pages
}

/** "Adds about 4 pages", "Fits on the pages above". */
const addsLine = (n: number): string => (n === 0 ? 'Fits on the pages above' : `Adds about ${n} ${n === 1 ? 'page' : 'pages'}`)

/** Under the Every meal switch: "Adds about 4 pages", or the count still on its way. */
export const mealPagesLine = (days: number, chart: boolean, size: ReportSize | null, layout: PdfLayout = NO_EXTRAS): string => {
  if (!size) return 'Counting the meals…'
  return addsLine(pageEstimate(days, chart, size, layout) - pageEstimate(days, chart, null, layout))
}

/** The Nutrients section's rows as the sheet counts them before the report is read: every
 *  nutrient, since which have tracked days isn't known yet. */
export const NUTRIENT_ROWS = NUTRIENT_KEYS.length

/** Under the Nutrients switch: "Adds about 1 page". */
export const nutrientPagesLine = (days: number, chart: boolean, cards: number): string =>
  addsLine(pageEstimate(days, chart, null, { cards, nutrients: NUTRIENT_ROWS }) - pageEstimate(days, chart, null, { cards, nutrients: 0 }))

/** The Exercises switch shows only once the period is counted and has an exercise. */
export const exercisesShown = (size: ReportSize | null): boolean => (size?.exercises ?? 0) > 0

/** Under the Exercises switch: "Adds about 1 page", for the table's `rows` after what `layout` holds. */
export const exercisePagesLine = (days: number, chart: boolean, rows: number, layout: PdfLayout): string =>
  addsLine(pageEstimate(days, chart, null, { ...layout, exercises: rows }) - pageEstimate(days, chart, null, { ...layout, exercises: 0 }))

/** "About 2 pages" (null while the meals are counted), and the privacy-mode warning when it's on. */
export const pagesLine = (pages: number | null, privacyMode: boolean): string =>
  `${pages === null ? 'Counting pages…' : `About ${pages} ${pages === 1 ? 'page' : 'pages'}`}${privacyMode ? ' · the PDF shows every figure, even with privacy mode on.' : ''}`

const kg = (g: number): string => (Math.round(g / 100) / 10).toFixed(1)
const oneDecimal = (n: number): string => (Math.round(n * 10) / 10).toString()
const DASH = '—'

/** "30 Nov – 29 Dec 2026", the year on the second date, and on both when they differ. */
export const rangeLabel = (r: { from: string; to: string }): string => {
  const fmt = (day: string, year: boolean) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' })
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4)
  return r.from === r.to ? fmt(r.to, true) : `${fmt(r.from, !sameYear)} – ${fmt(r.to, true)}`
}

const shortDay = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Against the daily target in words, never a negative: "target 2,000" or "120 over the 2,000 target". */
export const targetLine = (avg: number, target: number | null): string => {
  if (target === null) return 'estimate · no daily target'
  return avg > target ? `estimate · ${groupDigits(avg - target)} over the ${groupDigits(target)} target` : `estimate · target ${groupDigits(target)}`
}

export type Figure = { label: string; value: string; sub: string }

/** The days the PDF's "N of M" counts: the period, from the first day with history when that is
 *  later, as the nutrient page and Progress count them. `sinceDay` is `firstDayOf` the user. */
export const reportOf = (report: HealthReport, sinceDay: string | null): number =>
  countedDays(report.range, sinceDay, report.days.filter((d) => d.nutrients || d.eatenKcal > 0))

/** The six summary cards, from the report's days. */
export const summaryFigures = (report: HealthReport, sinceDay: string | null = null): Figure[] => {
  const { days, goals } = report
  const logged = days.filter((d) => d.eatenKcal > 0)
  const eaten = logged.reduce((s, d) => s + d.eatenKcal, 0)
  const avg = logged.length ? Math.round(eaten / logged.length) : null
  const workouts = days.reduce((s, d) => s + d.workouts, 0)
  const estimates = days.filter((d) => d.burnedKcal !== null)
  const burned = estimates.reduce((s, d) => s + (d.burnedKcal ?? 0), 0)
  const weights = days.filter((d): d is ReportDay & { weightG: number } => d.weightG !== null)
  const water = days.filter((d): d is ReportDay & { waterGlasses: number } => d.waterGlasses !== null)
  const glasses = water.length ? water.reduce((s, d) => s + d.waterGlasses, 0) / water.length : null
  const first = weights[0]
  const last = weights[weights.length - 1]
  return [
    { label: 'Eaten a day', value: avg === null ? DASH : `${groupDigits(avg)} kcal`, sub: avg === null ? 'no meals logged' : targetLine(avg, goals.kcalTarget) },
    { label: 'Days logged', value: `${logged.length} of ${Math.max(reportOf(report, sinceDay), logged.length)}`, sub: `streak ${report.streakDays}` },
    { label: 'Workouts', value: String(workouts), sub: `${oneDecimal(workouts / (days.length / 7))} a week` },
    { label: 'Burned in workouts', value: estimates.length ? `${groupDigits(burned)} kcal` : DASH, sub: estimates.length ? 'estimate' : 'no estimate' },
    {
      label: 'Weight change',
      value: weights.length > 1 ? healthText(last.weightG - first.weightG, 'weightChange', false) : DASH,
      sub: weights.length > 1 ? `${kg(first.weightG)} → ${kg(last.weightG)}` : weights.length ? `one weigh-in, ${kg(first.weightG)} kg` : 'no weigh-ins',
    },
    { label: 'Water a day', value: glasses === null ? DASH : `${oneDecimal(glasses)} ${glasses === 1 ? 'glass' : 'glasses'}`, sub: goals.waterGlasses === null ? 'no goal' : `goal ${goals.waterGlasses}` },
  ]
}

// ── Nutrients (SNW-67 design 10.3) ──

/** The report's days with a meal, as GET /nutrients/days gives them. */
export const nutrientDaysOf = (days: ReportDay[]): DayFigures[] =>
  days.flatMap((d) => (d.nutrients ? [{ day: d.day, n: d.nutrients.n, miss: d.nutrients.miss }] : []))

/** The nutrient cards' keys: protein, carbs and fat, then any other nutrient with a target. */
export const nutrientCardKeys = (targets: HealthReport['nutrientTargets']): NutrientKey[] =>
  [...ALWAYS_SHOWN, ...NUTRIENT_KEYS.filter((k) => !ALWAYS_SHOWN.includes(k) && targets?.[k] !== undefined)]

/** "Protein a day": the average over the fully tracked days, "18 of 30 days tracked", and the target. */
export const nutrientFigures = (report: HealthReport, sinceDay: string | null = null): Figure[] => {
  const days = nutrientDaysOf(report.days)
  const targets = report.nutrientTargets ?? {}
  const of = reportOf(report, sinceDay)
  return nutrientCardKeys(targets).map((key) => {
    const a = nutrientAverage(days, key, of)
    const target = targets[key]
    return {
      label: `${NUTRIENT[key].name} a day`,
      value: a.value === null ? DASH : pdfAmount(a.value, key),
      sub: `estimate · ${trackedLine(a)}${target === undefined ? '' : ` · target ${pdfAmount(target, key)}`}`,
    }
  })
}

/** The Nutrients section: every nutrient with a tracked day, its average a day and the target. */
export const nutrientTableRows = (report: HealthReport, sinceDay: string | null = null): string[][] => {
  const days = nutrientDaysOf(report.days)
  const targets = report.nutrientTargets ?? {}
  const of = reportOf(report, sinceDay)
  return NUTRIENT_KEYS.flatMap((key) => {
    const a = nutrientAverage(days, key, of)
    if (a.value === null) return []
    const target = targets[key]
    return [[NUTRIENT[key].name, pdfAmount(a.value, key), `${a.tracked} of ${a.of}`, target === undefined ? DASH : pdfAmount(target, key)]]
  })
}

/** One row per day, newest first, as the mockup's table, with protein, carbs and fat in grams. */
export const dayRows = (days: ReportDay[]): string[][] =>
  [...days].reverse().map((d) => [
    shortDay(d.day),
    d.eatenKcal > 0 ? groupDigits(d.eatenKcal) : DASH,
    d.burnedKcal === null ? DASH : groupDigits(d.burnedKcal),
    String(d.workouts),
    d.waterGlasses === null ? DASH : String(d.waterGlasses),
    d.weightG === null ? DASH : kg(d.weightG),
    ...ALWAYS_SHOWN.map((key) => pdfDayCell(d.nutrients, key)),
  ])

const W = 535
const H = 120
const PAD = 6

/** The weight chart: each weigh-in as a dot, the 7-entry average as the line, the target dashed.
 *  Null with no weigh-in in the range. */
export const weightChart = (days: ReportDay[], targetG: number | null): string | null => {
  const points = days.map((d, i) => ({ i, g: d.weightG })).filter((p): p is { i: number; g: number } => p.g !== null)
  if (!points.length) return null
  const { lo, hi } = weightScale(points.map((p) => p.g), targetG)
  const x = (i: number) => (days.length === 1 ? W / 2 : PAD + (i / (days.length - 1)) * (W - 2 * PAD))
  const y = (g: number) => PAD + (1 - (g - lo) / (hi - lo)) * (H - 2 * PAD)
  const avg = movingAverage(points.map((p) => p.g))
  const line = points.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(avg[k]).toFixed(1)}`).join(' ')
  const target = targetG === null ? '' : `<line x1="0" y1="${y(targetG).toFixed(1)}" x2="${W}" y2="${y(targetG).toFixed(1)}" stroke="${PDF_COLORS.coral}" stroke-dasharray="4 4" opacity=".7"/>`
  const dots = points.map((p) => `<circle cx="${x(p.i).toFixed(1)}" cy="${y(p.g).toFixed(1)}" r="2.6" fill="${PDF_COLORS.dot}"/>`).join('')
  // Full width of the page's text column, whatever scale WebKit prints at; the height follows.
  return `<svg class="chart" width="100%" viewBox="0 0 ${W} ${H}"><line x1="0" y1="${H - 1}" x2="${W}" y2="${H - 1}" stroke="${PDF_COLORS.rule}"/>${target}<path d="${line}" fill="none" stroke="${PDF_COLORS.orange}" stroke-width="2"/>${dots}</svg>`
    + (targetG === null ? '' : `<div class="note">target ${kg(targetG)} kg</div>`)
}

const nutrientSection = (report: HealthReport, sinceDay: string | null): string => {
  const rows = nutrientTableRows(report, sinceDay)
  return rows.length ? table(['Nutrient', 'Average a day', 'Days tracked', 'Target'], rows) : '<div class="note">No tracked days in this period.</div>'
}

// ── Exercises (SNW-120 16.3) ──
// shortcut: these two say what batch 4's bestSetText and volumeText say unmasked (lib/progress/exercises.ts on snw-120-b4); call those once both are on main.

/** "50 kg × 8", "25 reps", "1:15"; — when every set carried added weight. */
const bestCell = (measure: ReportExercise['measure'], best: ReportExercise['best']): string => {
  if (!best) return DASH
  if (measure === 'weight') return `${liftKg(best.weightG ?? 0)} kg × ${groupDigits(best.reps ?? 0)}`
  return measure === 'reps' ? `${groupDigits(best.reps ?? 0)} reps` : clockText(best.seconds ?? 0)
}

/** "2,335 kg" (rep·grams), "45 reps", "1:02:05". */
const volumeCell = (measure: ReportExercise['measure'], volume: number): string =>
  measure === 'weight' ? `${groupDigits(Math.round(volume / 1000))} kg` : measure === 'reps' ? `${groupDigits(volume)} reps` : clockText(volume)

/** The Exercises table's rows, in the reply's order (most sessions first). */
export const exerciseRows = (list: ReportExercise[]): string[][] =>
  list.map((e) => [e.name, groupDigits(e.sessions), groupDigits(e.sets), bestCell(e.measure, e.best), volumeCell(e.measure, e.volume)])

/** Every meal, one heading per day, newest day first. */
const mealList = (meals: ReportMeal[], timeZone: string): string => {
  const byDay = new Map<string, ReportMeal[]>()
  for (const m of meals) byDay.set(m.day, [...(byDay.get(m.day) ?? []), m])
  return [...byDay.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([day, list]) =>
    `<h4>${htmlEscape(shortDay(day))}</h4>${list.map((m) => {
      const items = m.items.map((i) => `${i.name} (${i.qty} ${i.unit}, ${groupDigits(i.kcal)} kcal)`).join(', ')
      return `<div class="meal"><div><b>${htmlEscape(`${SLOT_LABEL[m.slot]} · ${timeIn(m.eatenAt, timeZone)}`)}</b><div class="what">${htmlEscape(items)}</div></div><div class="n">${htmlEscape(`${groupDigits(m.kcal)} kcal`)}</div></div>`
    }).join('')}`).join('')
}

export type PdfOptions = {
  chart: boolean; meals: boolean; name: string; timeZone: string; /** The Nutrients section; off when left out. */ nutrients?: boolean
  /** The Exercises section (SNW-120); off when left out. */
  exercises?: boolean
  /** The user's first day (`firstDayOf`), where "N of M days" starts when it is inside the period. */
  sinceDay?: string | null
}

/** The whole document. Every string from the account is escaped. */
export const healthPdfHtml = (report: HealthReport, opts: PdfOptions): string => {
  const chart = opts.chart ? weightChart(report.days, report.goals.targetWeightG) : null
  const exercises = opts.exercises ? report.exercises ?? null : null
  const body = [
    '<h3>Summary</h3>',
    figureRow([...summaryFigures(report, opts.sinceDay ?? null), ...nutrientFigures(report, opts.sinceDay ?? null)].map((f) => figureCard(f.label, f.value, f.sub))),
    opts.chart ? `<h3>Weight</h3>${chart ?? '<div class="note">No weigh-ins in this period.</div>'}` : '',
    '<h3>Day by day</h3>',
    table(['Day', 'Eaten (kcal)', 'Burned (kcal)', 'Workouts', 'Water', 'Weight (kg)', 'Protein (g)', 'Carbs (g)', 'Fat (g)'], dayRows(report.days)),
    opts.nutrients ? `<h3>Nutrients</h3>${nutrientSection(report, opts.sinceDay ?? null)}` : '',
    exercises ? `<h3>Exercises</h3>${exercises.length ? table(['Exercise', 'Sessions', 'Sets', 'Best set', 'Volume'], exerciseRows(exercises)) : '<div class="note">No exercises in this period.</div>'}` : '',
    opts.meals && report.meals ? `<h3>Every meal</h3>${report.meals.length ? mealList(report.meals, opts.timeZone) : '<div class="note">No meals in this period.</div>'}` : '',
  ].join('')
  return pdfDocument({ rangeLabel: rangeLabel(report.range), meta: opts.name || undefined, body, footer: [exercises ? PDF_SOURCES_WITH_EXERCISES : PDF_SOURCES, PDF_TARGET_NOTE, PDF_NUTRIENT_NOTE] })
}

/** `snack-n-sweat-report-2026-11-30-to-2026-12-29.pdf`. */
export const pdfFileName = (r: { from: string; to: string }): string => `snack-n-sweat-report-${r.from}-to-${r.to}.pdf`
