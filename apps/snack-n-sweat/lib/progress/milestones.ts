// Target weight milestones on the phone (SNW-72, design 7.3): the words, where each ring sits on
// the weight chart, and whether Today shows the note. The server decides what was reached
// (snw-api services/weightMilestones.ts). No figure, no praise, no colour change. Pure.
import type { MilestoneQuarter, WeightMilestones } from '@snack-n-sweat/types'
import { addDays } from '../days'

export const MILESTONE_TITLE: Record<MilestoneQuarter, string> = {
  1: 'A quarter of the way to your target weight',
  2: 'Half of the way to your target weight',
  3: 'Three quarters of the way to your target weight',
}

/** The ring's label on the chart. */
export const MILESTONE_MARK: Record<MilestoneQuarter, string> = { 1: '¼', 2: '½', 3: '¾' }

/** How long Today shows the note after the day it was reached (design 7.3). */
export const NOTE_DAYS = 7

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

/** Stable per start and quarter, so a new target brings a new note and a × holds for this one. */
export const milestoneKey = (m: WeightMilestones, quarter: MilestoneQuarter): string => `weight_milestone:${m.start?.day ?? 'none'}:${quarter}`

/** Today's note: the furthest quarter, for 7 days from the day it was reached, unless its × was
 *  tapped. */
export const todayMilestone = (m: WeightMilestones | undefined, today: string, dismissed: Record<string, string>): { key: string; title: string } | null => {
  const r = latestReached(m)
  if (!m || !r || r.day > today || r.day < addDays(today, 1 - NOTE_DAYS)) return null
  const key = milestoneKey(m, r.quarter)
  return key in dismissed ? null : { key, title: MILESTONE_TITLE[r.quarter] }
}
