// Highlights on Today (SNW-68, small-features design 3): snw-api decides what is true and writes
// the sentence with tokens; this fills each token through the health formatters, so privacy mode
// masks every figure. Pure, so it's tested under node.
import type { FigureKind, Highlight, HighlightRule, HighlightsReply } from '@snack-n-sweat/types'
import { countText, groupDigits, healthText, HIDDEN_LABEL, kgSpoken, timeSpoken } from './format/health'
import type { IconName } from './icons'
import type { ChipTint } from '../theme/gradients'
import { pruneDismissed } from '@/store/seen'

/** Most highlights in Today's card (S5). */
export const MAX_HIGHLIGHTS = 2

/** Kinds privacy mode hides. Day, week and times counts stay, as the streak pill does. */
const MASKS: ReadonlySet<FigureKind> = new Set<FigureKind>(['count', 'kcal', 'weight', 'glasses', 'lift', 'reps', 'seconds'])

/** A figure's text, or null for a kind this app doesn't know. `spoken`: what VoiceOver reads,
 *  where it differs ("1:05" would be read as a time of day). */
const figureText = (kind: FigureKind, value: number, masked: boolean, spoken = false): string | null => {
  switch (kind) {
    case 'days':
    case 'weeks':
    case 'times':
      return groupDigits(Math.round(value))
    case 'count':
    case 'glasses':
      return countText(Math.round(value), null, masked)
    case 'kcal':
      return healthText(value, 'kcal', masked)
    case 'weight':
      return healthText(value, 'weight', masked)
    case 'lift':
      return spoken && !masked ? kgSpoken(value) : healthText(value, 'lift', masked)
    case 'reps':
      return healthText(Math.round(value), 'reps', masked)
    case 'seconds':
      return spoken && !masked ? timeSpoken(Math.round(value)) : healthText(Math.round(value), 'seconds', masked)
    default:
      return null
  }
}

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** `text` with each `{token}` filled from `figures`; null when a token has no figure or a figure
 *  can't be read, so a half-filled sentence never shows. `spoken` reads a masked figure as
 *  "Hidden", for VoiceOver. */
export const fillHighlight = (text: string, figures: Highlight['figures'], masked: boolean, spoken = false): string | null => {
  let ok = true
  const out = text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const f = own(figures, name) ? figures[name] : undefined
    const filled = f && typeof f.value === 'number' && Number.isFinite(f.value) ? figureText(f.kind, f.value, masked, spoken) : null
    if (filled === null) {
      ok = false
      return ''
    }
    return spoken && masked && MASKS.has(f!.kind) ? HIDDEN_LABEL : filled
  })
  return ok ? out : null
}

/** Where a tap goes: only these, whatever the server sends. */
export type HighlightLink = { view: 'days' | 'weight'; month?: string } | { view: 'exercises'; key: string } | { view: 'nutrients'; key: 'prot' | 'fib' }

/** A library key or your own, as snw-api's LIBRARY_KEY and OWN_KEY. */
const EXERCISE_KEY = /^([a-z][a-z0-9_]{1,39}|m:[a-z0-9]{10})$/

const exerciseKeyOf = (encoded: string): string | null => {
  try {
    const key = decodeURIComponent(encoded)
    return EXERCISE_KEY.test(key) ? key : null
  }
  catch {
    return null
  }
}

export const linkOf = (route: string | null): HighlightLink | null => {
  if (route === '/progress?view=days') return { view: 'days' }
  if (route === '/progress?view=weight') return { view: 'weight' }
  const m = route ? /^\/progress\?view=days&month=(\d{4}-(0[1-9]|1[0-2]))$/.exec(route) : null
  if (m) return { view: 'days', month: m[1] }
  // SNW-113 Q10: a run note opens Nutrients on its chip; no other nutrient has a run.
  const n = route ? /^\/progress\?view=nutrients&key=(prot|fib)$/.exec(route) : null
  if (n) return { view: 'nutrients', key: n[1] as 'prot' | 'fib' }
  const e = route ? /^\/progress\?view=exercises&key=([^&#]+)$/.exec(route) : null
  const key = e ? exerciseKeyOf(e[1]) : null
  return key ? { view: 'exercises', key } : null
}

const ICONS: Record<HighlightRule, { icon: IconName; tint: ChipTint }> = {
  weight_milestone: { icon: 'goals', tint: 'teal' },
  workouts_month_best: { icon: 'workout', tint: 'violet' },
  logging_best: { icon: 'streak', tint: 'orange' },
  target_run: { icon: 'burned', tint: 'amber' },
  water_run: { icon: 'water', tint: 'blue' },
  workout_weeks: { icon: 'workout', tint: 'green' },
  protein_run: { icon: 'meal', tint: 'green' },
  fibre_run: { icon: 'meal', tint: 'lime' },
  repeat_meal: { icon: 'meal', tint: 'orange' },
  month_logged: { icon: 'review', tint: 'violet' },
  exercise_best: { icon: 'workout', tint: 'blue' },
}

export type UsualAction = { label: string; mealId: string; name: string }

export type ShownHighlight = {
  key: string
  ruleId: HighlightRule
  title: string
  body: string | null
  /** The row's one VoiceOver sentence. */
  label: string
  /** A figure on it is masked: a tap on its text peeks. */
  hidesFigure: boolean
  link: HighlightLink | null
  action: UsualAction | null
  icon: IconName
  tint: ChipTint
}

/** One highlight as Today shows it, or null when its text can't be filled. A rule this app
 *  doesn't know still shows, with a plain icon; an action it doesn't know is left off. */
export const shownHighlight = (h: Highlight, masked: boolean): ShownHighlight | null => {
  if (!h || typeof h.title !== 'string' || typeof h.key !== 'string' || !h.figures || typeof h.figures !== 'object') return null
  // A figure of a kind this app can't fill means the server and this app disagree.
  if (Object.values(h.figures).some((f) => !f || figureText(f.kind, 0, false) === null)) return null
  const title = fillHighlight(h.title, h.figures, masked)
  const body = h.body === null ? null : fillHighlight(h.body, h.figures, masked)
  if (title === null || (h.body !== null && body === null)) return null
  const spokenTitle = fillHighlight(h.title, h.figures, masked, true)!
  const spokenBody = h.body === null ? null : fillHighlight(h.body, h.figures, masked, true)
  const link = linkOf(h.route)
  const action = h.action?.kind === 'saveUsual' && typeof h.action.mealId === 'string' && typeof h.action.name === 'string'
    ? { label: h.action.label, mealId: h.action.mealId, name: h.action.name }
    : null
  const look: { icon: IconName; tint: ChipTint } = ICONS[h.ruleId] ?? { icon: 'sparkles', tint: 'indigo' }
  const hidesFigure = masked && Object.values(h.figures).some((f) => MASKS.has(f.kind))
  return {
    key: h.key,
    ruleId: h.ruleId,
    title,
    body,
    // A masked row's tap peeks instead (SNW-114), so it says so only when it opens Progress.
    label: `Highlight. ${spokenTitle}.${spokenBody ? ` ${spokenBody}` : ''}${link && !hidesFigure ? ' Opens Progress.' : ''}`,
    hidesFigure,
    link,
    action,
    icon: look.icon,
    tint: look.tint,
  }
}

/** Dismissed with a save or a × on any `repeat_meal` (SNW-115): no `repeat_meal` then for the
 *  same 7 days, so the prompt shows at most once a week. */
export const REPEAT_MEAL_QUIET = 'repeat_meal'

/** The keys a × on `h` dismisses. */
export const dismissKeysOf = (h: Pick<ShownHighlight, 'key' | 'ruleId'>): string[] =>
  h.ruleId === 'repeat_meal' ? [h.key, REPEAT_MEAL_QUIET] : [h.key]

const NUTRIENT_RUNS = new Set<string>(['protein_run', 'fibre_run'])

/** What Today's card shows: today's reply only (a saved copy of another day may no longer be
 *  true), nothing while warming up, none dismissed in the last 7 days, at most one nutrient run
 *  (SNW-113 Q8: the server sends both, so a × on one leaves the other), at most two. */
export const todayHighlights = (reply: HighlightsReply | undefined, today: string, dismissed: Record<string, string>, masked: boolean): ShownHighlight[] => {
  if (!reply || reply.date !== today || reply.warmingUp || !Array.isArray(reply.highlights)) return []
  const hidden = pruneDismissed(dismissed, today)
  return reply.highlights
    .filter((h) => !own(hidden, h.key) && !(h.ruleId === 'repeat_meal' && own(hidden, REPEAT_MEAL_QUIET)))
    .map((h) => shownHighlight(h, masked))
    .filter((h): h is ShownHighlight => h !== null)
    .filter((h, i, list) => !NUTRIENT_RUNS.has(h.ruleId) || list.findIndex((x) => NUTRIENT_RUNS.has(x.ruleId)) === i)
    .slice(0, MAX_HIGHLIGHTS)
}

/** Today's usual-meal saves (SNW-112): one at a time, and each meal once. The key is cleared on
 *  success, so a tap after it, while the row is still on screen, would be a new intent to the
 *  server; this sends nothing then. A failed save can be tried again, with the same key.
 *  `settle` forgets a saved meal once a reply no longer offers it, so a meal offered again later
 *  (its usual meal deleted) can be saved again. */
export const usualSaver = (send: (action: UsualAction) => Promise<unknown>) => {
  let busy = false
  const saved = new Set<string>()
  return {
    /** True when this call sent the save and it succeeded; false when it sent nothing. */
    save: async (action: UsualAction): Promise<boolean> => {
      if (busy || saved.has(action.mealId)) return false
      busy = true
      try {
        await send(action)
        saved.add(action.mealId)
        return true
      }
      finally {
        busy = false
      }
    },
    settle: (reply: HighlightsReply | undefined) => {
      if (!reply || !Array.isArray(reply.highlights)) return
      const offered = new Set(reply.highlights.map((h) => h.action?.mealId))
      for (const id of saved) if (!offered.has(id)) saved.delete(id)
    },
  }
}
