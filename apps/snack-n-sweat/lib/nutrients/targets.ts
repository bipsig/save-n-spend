// Nutrient targets and own figures' nutrients (SNW-67 design 6, 7.1) as the screens type and
// read them. Pure, so it's tested. A blank stays blank: an empty field is no target and no
// figure, never 0. No suggested value anywhere; the bounds the server keeps only catch typos.
import type { NutrientInfo, NutrientKey, Nutrients, OwnNutrientKey, OwnNutrients } from '@snack-n-sweat/types'
import { nutrientAmount } from '@/lib/format/health'
import { NUTRIENT, NUTRIENT_KEYS } from './list'

/** The nutrients an own figure can carry, as on a pack label (snw-api's OWN_NUTRIENT_KEYS). */
export const OWN_KEYS: readonly OwnNutrientKey[] = ['prot', 'carb', 'fat', 'fib', 'sug', 'sat', 'na', 'chol']

/** Typed text in the shown unit to 1/1000 of it, or why it can't be. Empty is `blank`. */
export const parseAmount = (text: string, info: Pick<NutrientInfo, 'digits'>): { ok: true; value: number | null } | { ok: false; problem: string } => {
  const t = text.trim().replace(/,/g, '')
  if (!t) return { ok: true, value: null }
  if (!/^\d{1,6}(\.\d+)?$/.test(t)) return { ok: false, problem: 'Type a number like 120' }
  const decimals = t.split('.')[1]?.length ?? 0
  // A nutrient shown with no decimals still takes one typed: 0.5 mg of copper is a real label.
  const allowed = Math.max(1, info.digits)
  if (decimals > allowed) return { ok: false, problem: `Use up to ${allowed === 1 ? '1 decimal' : `${allowed} decimals`}` }
  return { ok: true, value: Math.round(Number(t) * 1000) }
}

/** A stored amount back as the field types it: "120", "2.4", no grouping. */
export const amountText = (v: number): string => String(Number((v / 1000).toFixed(3)))

/** What a target's field holds once typed: a number above 0, or blank for "no target". */
export const parseTarget = (text: string, key: NutrientKey): { ok: true; value: number | null } | { ok: false; problem: string } => {
  const r = parseAmount(text, NUTRIENT[key])
  if (r.ok && r.value === 0) return { ok: false, problem: 'Type a number above 0, or remove the target' }
  return r
}

const NB = '\u00a0'

/** A target's row: "120 g", "No target"; masked "•• g". */
export const targetText = (targets: Nutrients, key: NutrientKey, masked: boolean): string => {
  const v = targets[key]
  if (v === undefined) return 'No target'
  return `${masked ? '••' : nutrientAmount(v, NUTRIENT[key].digits)}${NB}${NUTRIENT[key].unit}`
}

/** The targets set, in the list's order. */
export const setKeys = (targets: Nutrients): NutrientKey[] => NUTRIENT_KEYS.filter((k) => targets[k] !== undefined)

/** The Goals row's value and line: "2 set" with "Protein and fibre", or "None set". */
export const targetsSummary = (targets: Nutrients): { value: string; sub: string } => {
  const keys = setKeys(targets)
  if (!keys.length) return { value: 'None set', sub: 'Any nutrient you want to follow' }
  const names = keys.map((k, i) => (i === 0 ? NUTRIENT[k].name : NUTRIENT[k].name.toLowerCase()))
  const sub = names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
  return { value: `${keys.length} set`, sub }
}

/** The set with one target changed or removed (null). PUT replaces the set, so the whole map goes. */
export const withTarget = (targets: Nutrients, key: NutrientKey, value: number | null): Nutrients => {
  const next: Nutrients = { ...targets }
  if (value === null) delete next[key]
  else next[key] = value
  return next
}

/** A stored map with only its numbers: a user from a server before targets has none. */
export const targetsOf = (targets: Nutrients | null | undefined): Nutrients =>
  Object.fromEntries(Object.entries(targets ?? {}).filter(([, v]) => typeof v === 'number')) as Nutrients

/** The own-figure fields as typed, each blank or text. */
export type OwnFields = Partial<Record<OwnNutrientKey, string>>

/** The first field that can't be sent, with its problem, or null. */
export const ownFieldsProblem = (fields: OwnFields): { key: OwnNutrientKey; problem: string } | null => {
  for (const k of OWN_KEYS) {
    const r = parseAmount(fields[k] ?? '', NUTRIENT[k])
    if (!r.ok) return { key: k, problem: r.problem }
  }
  return null
}

/**
 * The fields, typed for the row's whole amount (as its kcal is), as per-unit nutrients for the
 * figure: only the ones typed, null when none. A typed 0 stays 0.
 */
export const ownNutrientsPerUnit = (fields: OwnFields, qty: number): OwnNutrients | null => {
  const per: OwnNutrients = {}
  const q = qty > 0 ? qty : 1
  for (const k of OWN_KEYS) {
    const r = parseAmount(fields[k] ?? '', NUTRIENT[k])
    if (r.ok && r.value !== null) per[k] = Math.round(r.value / q)
  }
  return Object.keys(per).length ? per : null
}
