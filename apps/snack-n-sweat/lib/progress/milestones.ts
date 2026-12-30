// Target weight milestones on the phone (SNW-72, design 7.3): the words and where each ring sits
// on the weight chart. The server decides what was reached (snw-api services/weightMilestones.ts)
// and Today's note is its weight_milestone highlight. No figure, no praise, no colour change. Pure.
import type { MilestoneQuarter, WeightMilestones } from '@snack-n-sweat/types'

export const MILESTONE_TITLE: Record<MilestoneQuarter, string> = {
  1: 'A quarter of the way to your target weight',
  2: 'Half of the way to your target weight',
  3: 'Three quarters of the way to your target weight',
}

/** The ring's label on the chart. */
export const MILESTONE_MARK: Record<MilestoneQuarter, string> = { 1: '¼', 2: '½', 3: '¾' }

const at = (day: string) => new Date(`${day}T12:00:00Z`)
const short = (day: string) => at(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const long = (day: string) => at(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/** The furthest quarter reached, or null. */
export const latestReached = (m: WeightMilestones | undefined): WeightMilestones['reached'][number] | null =>
  m && m.reached.length ? m.reached.reduce((a, b) => (b.quarter > a.quarter ? b : a)) : null

/** The one line under the chart: "Half of the way to your target weight · reached 12 Dec". */
export const milestoneLine = (m: WeightMilestones | undefined): string | null => {
  const r = latestReached(m)
  return r ? `${MILESTONE_TITLE[r.quarter]} · reached ${short(r.day)}` : null
}

/** Added to the chart's VoiceOver sentence, masked or not: "Half of the way to your target
 *  weight, reached 12 December." */
export const milestoneSpoken = (m: WeightMilestones | undefined): string | null => {
  const r = latestReached(m)
  return r ? `${MILESTONE_TITLE[r.quarter]}, reached ${long(r.day)}.` : null
}

/** A ring for each quarter whose day is an entry on the chart; a day outside the range has
 *  only the line. */
export const ringMarks = (items: { day: string }[], m: WeightMilestones | undefined): { index: number; quarter: MilestoneQuarter; mark: string }[] =>
  (m?.reached ?? []).flatMap((r) => {
    const index = items.findIndex((e) => e.day === r.day)
    return index < 0 ? [] : [{ index, quarter: r.quarter, mark: MILESTONE_MARK[r.quarter] }]
  })
