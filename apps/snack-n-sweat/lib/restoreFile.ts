// Restore from a file (SNW-56): what the phone checks before anything is sent, and the words the
// two sheets show. snw-api checks the same again and has the last word. Pure, so it's tested under node.
import type { RestoreCounts, RestoreReply } from '@/lib/api/contract'

/** The server's own body limit for a restore (snw-api app.ts). */
export const MAX_RESTORE_BYTES = 10 * 1024 * 1024
const EXPORT_APP = 'snack-n-sweat'
const EXPORT_VERSION = 1

export const RESTORE_KINDS = ['meals', 'workouts', 'weights', 'water', 'usualMeals', 'myFoods'] as const satisfies readonly (keyof RestoreCounts)[]

export type CheckedFile =
  | { ok: true; file: Record<string, unknown>; counts: RestoreCounts; exportedAt: string }
  | { ok: false; message: string }

export const RESTORE_REFUSALS = {
  notJson: "That file isn't valid JSON.",
  saveNSpend: "That's a Save n Spend backup, not a Snack n Sweat export.",
  notOurs: "That file isn't a Snack n Sweat export.",
  newer: 'That export is from a newer Snack n Sweat. Update the app, then restore it.',
  tooBig: "That file is over 10 MB, so it can't be restored.",
} as const

const lengthOf = (v: unknown): number => (Array.isArray(v) ? v.length : 0)

/** The picked file's text → the file to send and what it holds, or why it can't be restored. */
export const checkRestoreText = (text: string, bytes: number = text.length): CheckedFile => {
  if (bytes > MAX_RESTORE_BYTES) return { ok: false, message: RESTORE_REFUSALS.tooBig }
  let file: unknown
  try {
    file = JSON.parse(text)
  }
  catch {
    return { ok: false, message: RESTORE_REFUSALS.notJson }
  }
  if (!file || typeof file !== 'object' || Array.isArray(file)) return { ok: false, message: RESTORE_REFUSALS.notOurs }
  const f = file as Record<string, unknown>
  if (f.app === undefined && (Array.isArray(f.transactions) || Array.isArray(f.accounts))) return { ok: false, message: RESTORE_REFUSALS.saveNSpend }
  const ours = f.app === EXPORT_APP || (f.app === undefined && typeof f.exportedAt === 'string' && Array.isArray(f.meals))
  if (!ours || typeof f.exportedAt !== 'string') return { ok: false, message: RESTORE_REFUSALS.notOurs }
  if (typeof f.version === 'number' && f.version > EXPORT_VERSION) return { ok: false, message: RESTORE_REFUSALS.newer }
  const counts = Object.fromEntries(RESTORE_KINDS.map((k) => [k, lengthOf(f[k])])) as RestoreCounts
  return { ok: true, file: f, counts, exportedAt: f.exportedAt }
}

const WORDS: Record<keyof RestoreCounts, [string, string]> = {
  meals: ['meal', 'meals'],
  workouts: ['workout', 'workouts'],
  weights: ['weight', 'weights'],
  water: ['day of water', 'days of water'],
  usualMeals: ['usual meal', 'usual meals'],
  myFoods: ['of your figures', 'of your figures'],
}

const counted = (n: number, kind: keyof RestoreCounts): string => `${n.toLocaleString('en-IN')} ${WORDS[kind][n === 1 ? 0 : 1]}`

/** "214 meals, 38 workouts, 61 weights, 120 days of water, 6 usual meals, 14 of your figures". */
export const fileSummary = (counts: RestoreCounts): string => {
  const parts = RESTORE_KINDS.filter((k) => counts[k] > 0).map((k) => counted(counts[k], k))
  return parts.length ? parts.join(', ') : 'No entries'
}

/** "Export from 28 Dec 2026", the day it was made in the account's zone. */
export const exportedLine = (exportedAt: string, timeZone: string): string => {
  const d = new Date(exportedAt)
  if (Number.isNaN(d.getTime())) return 'Export'
  return `Export from ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone })}`
}

const LABELS: Record<keyof RestoreCounts, string> = { meals: 'Meals', workouts: 'Workouts', weights: 'Weights', water: 'Water', usualMeals: 'Usual meals', myFoods: 'Your figures' }

/** The result sheet's rows: each kind the file held, "12 added" over "202 already here". */
export const resultRows = (reply: RestoreReply): { label: string; added: string; here: string | null }[] => {
  const rows = RESTORE_KINDS.filter((k) => reply.added[k] + reply.skipped[k] > 0).map((k) => ({
    label: LABELS[k],
    added: `${reply.added[k].toLocaleString('en-IN')} added`,
    here: reply.skipped[k] > 0 ? `${reply.skipped[k].toLocaleString('en-IN')} ${k === 'water' ? (reply.skipped[k] === 1 ? 'day ' : 'days ') : ''}already here` : null,
  }))
  const extra = [reply.added.goals && 'Goals', reply.added.nutrientTargets && 'Nutrient targets'].filter((l): l is string => !!l)
  return [...rows, ...extra.map((label) => ({ label, added: 'Added', here: null }))]
}

/** The result sheet's line for own exercises skipped over a name already in use (SNW-127), or null. */
export const clashLine = (reply: RestoreReply): string | null => {
  const n = reply.nameClashes ?? 0
  if (n <= 0) return null
  return n === 1
    ? 'Skipped 1 of your own exercises: you already have one with that name. Its workouts keep the name they were saved with.'
    : `Skipped ${n.toLocaleString('en-IN')} of your own exercises: you already have ones with those names. Their workouts keep the names they were saved with.`
}
