// The meal reader (design 5.5, 5.6, D2 = A): where Apple's on-device model runs and the setting is
// on, the model splits the meal, estimates grams and calls lookupFood once per item; the food
// table gives kcal per 100 g and the app works out every table-backed kcal itself from the food
// and the grams. A food the table lacks keeps the model's kcal as a Rough guess. Anywhere else,
// or when the model fails or takes too long, the rule parser reads the meal as before. Pure: the
// model comes in as a MealModel, so tests run it with a fake.
import { findFood, normalizeName, singularName, type FoodIndex } from '@/lib/api/data/findFood'
import type { Food, MyFood } from '@snack-n-sweat/types'
import { APP_UNITS, defaultUnit, forWeight, gramsPerMl, isMeasured, itemsFromParsed, kcalFor, unitGrams, type DraftItem } from './items'
import { MAX_TEXT, parseMeal } from './ruleParser'

/** One item as the model returns it (the schema below). */
export type ReaderItem = { name: string; quantity: number; unit: string; grams: number; foodId: string; guessKcal: number }

/** The tool's body: one food name and the model's grams in, a line for the model out. */
export type LookupFood = (args: { name: string; grams: number }) => string

/** Apple's on-device model as the reader needs it; lib/food/appleReader.ts is the real one. */
export interface MealModel {
  /** Whether the on-device model can run now. False rather than a throw. */
  available: () => Promise<boolean>
  /** Loads the model ahead of the first read. */
  prepare?: () => Promise<void>
  /** The items, with lookupFood called by the model while it reads. */
  read: (text: string, lookupFood: LookupFood, signal: AbortSignal) => Promise<ReaderItem[]>
}

/** Design 5.5: a read that takes longer goes to the rule parser. */
export const MODEL_TIMEOUT_MS = 5000

const MAX_ITEMS = 20
const MAX_GRAMS = 5000
const MAX_KCAL = 5000

const UNIT_WORDS = [...APP_UNITS, 'handful']

// The spike's instructions (model-kcal-test/KcalCore.swift), with the tool step and g and ml.
export const INSTRUCTIONS = [
  'You split an Indian meal description into separate foods and drinks with quantities.',
  "The text may mix Hindi and English (Hinglish): 'aur' means and, 'ek' one, 'do' two, 'teen' three, 'aadha' half, 'chawal' rice.",
  "Split combinations like 'rajma chawal' into 'rajma' and 'rice'. Keep a dish name whole (dal makhani, masala dosa). Do not invent foods that are not mentioned.",
  "When the text gives grams or millilitres, use unit 'g' or 'ml' and put that number in quantity.",
  'For every item call lookupFood once with its name and your estimate of grams. Copy the id it returns into foodId.',
  'Only when it says notFound, put your own kcal estimate in guessKcal. Never comment or advise.',
].join('\n')

export const LOOKUP_DESCRIPTION = 'Look up one food in the food table. Call it once for every item in the meal.'

export const LOOKUP_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'The food as the user wrote it, singular, lower case' },
    grams: { type: 'integer', description: 'Your estimate of grams for the whole quantity' },
  },
  required: ['name', 'grams'],
} as const

export const MEAL_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      description: 'Every separate food or drink in the meal',
      minItems: 1,
      maxItems: MAX_ITEMS,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Food or drink in lower case, singular, as Indians say it. Keep a dish name whole.' },
          quantity: { type: 'number', description: "How many units, or the grams or millilitres when unit is 'g' or 'ml'. 0.5 for half. 1 when not stated." },
          unit: { type: 'string', enum: UNIT_WORDS, description: 'The unit the quantity counts' },
          grams: { type: 'integer', description: 'Grams for the whole quantity, as served in a typical Indian home' },
          foodId: { type: 'string', description: 'The id lookupFood returned for this item, or an empty string when it said notFound' },
          guessKcal: { type: 'integer', description: 'Only when lookupFood said notFound: your own kcal estimate for the whole quantity. Otherwise 0.' },
        },
        required: ['name', 'quantity', 'unit', 'grams', 'foodId', 'guessKcal'],
      },
    },
  },
  required: ['items'],
} as const

/** The model's answer, checked: anything not in the schema's shape is dropped, never trusted. */
export const parseReaderJson = (text: string | undefined): ReaderItem[] => {
  if (!text) return []
  let raw: unknown
  try {
    raw = JSON.parse(text)
  }
  catch {
    return []
  }
  const items = (raw as { items?: unknown })?.items
  if (!Array.isArray(items)) return []
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
  return items.slice(0, MAX_ITEMS).flatMap((i): ReaderItem[] => {
    if (!i || typeof i !== 'object') return []
    const o = i as Record<string, unknown>
    const name = typeof o.name === 'string' ? o.name.trim().toLowerCase().slice(0, 80) : ''
    if (!name) return []
    return [{
      name,
      quantity: num(o.quantity),
      unit: typeof o.unit === 'string' ? o.unit.trim().toLowerCase() : '',
      grams: Math.round(num(o.grams)),
      foodId: typeof o.foodId === 'string' ? o.foodId.trim() : '',
      guessKcal: Math.round(num(o.guessKcal)),
    }]
  })
}

/** The lookupFood tool (design 5.6): the same search as the rule path and the dish picker. */
export const lookupFood = (index: FoodIndex, mine: MyFood[] = []): LookupFood => ({ name, grams }) => {
  const hit = findFood(String(name ?? ''), index, mine)
  if (!hit) return 'notFound'
  if (hit.via === 'mine') return `found | mine:${hit.myFood.key} | ${hit.myFood.label} | ${hit.myFood.kcalPerUnit} kcal a ${hit.myFood.unit} | your own figure`
  if (hit.foods.length > 1) return `combined dish: list these as separate items: ${hit.foods.map((f) => shortFoodName(f)).join(', ')}`
  const f = hit.foods[0]
  const g = Math.max(1, Math.round(Number(grams) || 0))
  return `found | ${f.id} | ${f.name} | ${f.kcal100} kcal per 100 g | ${kcalFor(f.kcal100, g)} kcal for ${g} g | ${f.source}`
}

const shortFoodName = (f: Food) => (f.source === 'recipe' ? f.name : f.name.split(',')[0].toLowerCase())

const MEASURE_WORDS: Record<string, 'g' | 'ml'> = { g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', ml: 'ml', mls: 'ml', millilitre: 'ml', milliliter: 'ml' }

/** The app's unit for the model's word, or null for one it doesn't know (the food's usual unit then). */
const unitOf = (unit: string): string | null => MEASURE_WORDS[unit] ?? (UNIT_WORDS.includes(unit) ? unit : null)

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

// Kcal per 100 g a rough guess should land in, by the kind of food its name says it is. Outside
// it the row asks to check the figure; the guess is still shown and editable.
const KINDS: { kind: string; words: RegExp; low: number; high: number }[] = [
  { kind: 'a drink', words: /\b(tea|chai|coffee|juice|lassi|shake|milkshake|smoothie|water|soda|cola|sherbet|sharbat|nimbu pani|lemonade|buttermilk|chaas|beer|wine|kadha|kahwa|drink)\b/, low: 0, high: 200 },
  { kind: 'a sweet', words: /\b(halwa|ladoo|laddu|laddoo|barfi|burfi|jalebi|gulab jamun|rasgulla|rasmalai|kheer|payasam|mithai|cake|pastry|chocolate|ice cream|peda|sandesh|sweet|dessert)\b/, low: 100, high: 650 },
  { kind: 'a fried snack', words: /\b(pakora|pakoda|bhajia|bhaji|samosa|kachori|chips|namkeen|bhujia|vada|puri|poori|bhatura|mathri|fries)\b/, low: 150, high: 650 },
]
const DISH = { kind: 'a dish', low: 20, high: 650 }

/** A rough guess far from what its kind of food usually is, or null when it looks plausible. */
export const guessCheck = (item: Pick<DraftItem, 'source' | 'name' | 'unit' | 'grams' | 'kcal'>): { kind: string; way: 'high' | 'low' } | null => {
  if (item.source !== 'guess' || item.grams <= 0) return null
  const name = normalizeName(item.name)
  const range = KINDS.find((k) => k.words.test(name)) ?? (item.unit === 'glass' || item.unit === 'ml' ? KINDS[0] : DISH)
  const per100 = (item.kcal * 100) / item.grams
  if (per100 > range.high) return { kind: range.kind, way: 'high' }
  if (per100 < range.low || item.kcal <= 0) return { kind: range.kind, way: 'low' }
  return null
}

/** "Rough guess looks high for a drink, check the kcal". */
export const guessCheckLine = ({ kind, way }: { kind: string; way: 'high' | 'low' }): string => `Rough guess looks ${way} for ${kind}, check the kcal`

let next = 0
const newKey = () => `m${Date.now().toString(36)}${(next++).toString(36)}`

/** The model's items → rows. Every table-backed kcal is worked out here from the food and the
 *  grams; the model's own arithmetic and any id it made up are never used. */
export const itemsFromModel = (items: ReaderItem[], index: FoodIndex, mine: MyFood[] = []): DraftItem[] =>
  items.slice(0, MAX_ITEMS).flatMap((m): DraftItem[] => {
    const name = singularName(normalizeName(m.name)) || m.name
    const named = unitOf(m.unit)
    const unit = named ?? 'serving'
    const measured = isMeasured(unit)
    const quantity = m.quantity > 0 ? clamp(m.quantity, 0.5, measured ? MAX_GRAMS : 100) : measured ? clamp(m.grams, 1, MAX_GRAMS) : 1
    const ownKey = m.foodId.startsWith('mine:') ? m.foodId.slice(5) : null
    const own = ownKey ? mine.find((x) => x.key === ownKey) : undefined
    const food = own ? undefined : index.byId.get(m.foodId)
    // An own figure, a combined dish, or an id the table doesn't hold: the rule path's lookup for
    // this one item, at the model's quantity and unit.
    if (own || !food) {
      const viaName = itemsFromParsed([{ name: own ? own.key : m.name, qty: quantity, unit }], index, mine)
      if (viaName.length !== 1 || !viaName[0].unmatched) return viaName
      // Not in the table: the model's estimate, tagged Rough guess, or a pick when it gave none.
      const grams = measured ? viaName[0].grams : clamp(m.grams, 0, MAX_GRAMS)
      const kcal = clamp(m.guessKcal, 0, MAX_KCAL)
      if (kcal <= 0 || grams <= 0) return viaName
      return [{ key: newKey(), name, foodId: null, source: 'guess', qty: quantity, unit, grams, kcal }]
    }
    const base = { key: newKey(), name, foodId: food.id, source: food.source, foodName: food.name }
    if (measured) {
      const f = forWeight(food, index)
      const grams = Math.max(1, Math.round(quantity * (unit === 'ml' ? gramsPerMl(f.name) : 1)))
      return [{ ...base, foodId: f.id, source: f.source, foodName: f.name, qty: quantity, unit, grams, kcal: kcalFor(f.kcal100, grams) }]
    }
    const c = checkedGrams(food, quantity, named, m.grams, index)
    return [{ ...base, qty: quantity, unit: c.unit, grams: c.value, kcal: kcalFor(food.kcal100, c.value), ...(c.checked ? { portionChecked: true } : {}) }]
  })

/** Design 5.6: the model's grams, unless under half or over double the food's usual portion for
 *  that quantity, then the usual portion ("Portion checked"). With no portion of the food's own
 *  to check against, the model's grams stand. */
const checkedGrams = (food: Food, quantity: number, modelUnit: string | null, modelGrams: number, index: FoodIndex): { value: number; unit: string; checked: boolean } => {
  const unit = modelUnit === null || (modelUnit === 'serving' && !food.portions.some((p) => p.unit === 'serving')) ? defaultUnit(food) : modelUnit
  const { grams: per, guessed } = unitGrams(food, unit, index.table.portions)
  const usual = Math.max(1, Math.round(quantity * per))
  const g = Math.round(modelGrams)
  if (guessed) return { value: g > 0 ? clamp(g, 1, MAX_GRAMS) : usual, unit, checked: false }
  if (g <= 0 || g < usual / 2 || g > usual * 2) return { value: usual, unit, checked: g > 0 }
  return { value: clamp(g, 1, MAX_GRAMS), unit, checked: false }
}

export type ReadResult = {
  parser: 'model' | 'rules'
  items: DraftItem[]
  /** Why the rule parser read it: no model here, the setting off, or the model failed. */
  fallback?: 'unavailable' | 'off' | 'error' | 'timeout' | 'empty'
}

const TIMEOUT = Symbol('timeout')

const within = <T>(p: Promise<T>, ms: number, controller: AbortController): Promise<T | typeof TIMEOUT> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort()
      resolve(TIMEOUT)
    }, ms)
    p.then((v) => { clearTimeout(timer); resolve(v) }, (e) => { clearTimeout(timer); reject(e) })
  })

/** Reads a typed meal with the model where it can, else with the rule parser. Never throws. */
export const readMeal = async (
  text: string,
  { model, enabled, index, mine = [], timeoutMs = MODEL_TIMEOUT_MS }: { model: MealModel | null; enabled: boolean; index: FoodIndex; mine?: MyFood[]; timeoutMs?: number },
): Promise<ReadResult> => {
  const meal = text.slice(0, MAX_TEXT)
  const rules = (fallback: ReadResult['fallback']): ReadResult => ({ parser: 'rules', items: itemsFromParsed(parseMeal(meal), index, mine), fallback })
  if (!model) return rules('unavailable')
  if (!enabled) return rules('off')
  const controller = new AbortController()
  // One budget for asking and reading, so the wait is never longer than the design's 5 s.
  const deadline = Date.now() + timeoutMs
  try {
    const ready = await within(model.available(), timeoutMs, controller)
    if (ready === TIMEOUT) return rules('timeout')
    if (!ready) return rules('unavailable')
    const items = await within(model.read(meal, lookupFood(index, mine), controller.signal), Math.max(0, deadline - Date.now()), controller)
    if (items === TIMEOUT) return rules('timeout')
    const rows = itemsFromModel(items, index, mine)
    return rows.length ? { parser: 'model', items: rows } : rules('empty')
  }
  catch {
    return rules('error')
  }
}
