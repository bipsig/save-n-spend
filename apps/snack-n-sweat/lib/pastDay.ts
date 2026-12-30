// A day opened from the calendar (SNW-69, design 4.2): Today's layout for that date, in words for
// a finished day ("under" or "over", never "left"). Pure, so it's tested under node.
import type { DayReply } from '@snack-n-sweat/types'
import { healthText, HIDDEN_LABEL } from './format/health'

/** "180 kcal under your target · estimate", "Estimate · no daily target", "Nothing logged". */
export const pastDayLine = (day: Pick<DayReply, 'kcal' | 'meals'>, masked: boolean): string => {
  if (day.meals.length === 0) return 'Nothing logged'
  if (day.kcal.target === null) return 'Estimate · no daily target'
  return `${healthText(day.kcal.target - day.kcal.eaten, 'kcalUnder', masked)} · estimate`
}

/** The weight tile: the weight entered that day, or "No weigh-in" (GET /day gives the latest on
 *  or before the date, which may be an earlier day's). */
export const weightThatDay = (day: Pick<DayReply, 'date' | 'weight'>, masked: boolean): { value: string; sub: string; spoken: string } =>
  day.weight.latestG !== null && day.weight.day === day.date
    ? { value: healthText(day.weight.latestG, 'weight', masked), sub: 'weighed in', spoken: `Weight, ${masked ? HIDDEN_LABEL : healthText(day.weight.latestG, 'weight', false)}, weighed in` }
    : { value: '—', sub: 'no weigh-in', spoken: 'Weight, no weigh-in' }

/** What VoiceOver reads for the hero. */
export const pastDaySpoken = (day: Pick<DayReply, 'kcal' | 'meals' | 'burned'>, masked: boolean): string => {
  if (masked) return `Eaten, ${HIDDEN_LABEL}`
  if (day.meals.length === 0) return 'Eaten, nothing logged'
  const line = day.kcal.target === null ? 'no daily target' : healthText(day.kcal.target - day.kcal.eaten, 'kcalUnder', false).replace(/\bkcal\b/, 'kilocalories')
  const burned = day.burned.workouts > 0 ? ` Estimated ${day.burned.kcal} kilocalories burned in workouts.` : ''
  return `Eaten, about ${day.kcal.eaten} kilocalories, ${line}. Estimate.${burned}`
}

export const dayPath = (date: string): string => `/day?date=${date}`
export const dayWorkoutsPath = (date: string): string => `/workouts?from=${date}&to=${date}`
