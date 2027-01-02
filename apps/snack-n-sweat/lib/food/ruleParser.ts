// The rule parser (design 5.5): a typed meal → items with a quantity and a unit, for phones
// without the on-device model. Words only; figures come from the food table afterwards. Pure.

/** `guessed`: the count may have meant grams ("10 gram dal"), so the row says "Portion guessed". */
export type ParsedItem = { name: string; qty: number; unit: string | null; guessed?: true }

/** The longest meal text the app reads (design 2.4). */
export const MAX_TEXT = 300

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, ek: 1,
  half: 0.5, aadha: 0.5, adha: 0.5, aadhi: 0.5,
  two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, panch: 5,
  six: 6, che: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, das: 10,
}

/** Every spelling of a unit → the unit the app shows. */
const UNITS: Record<string, string> = {
  piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece',
  plate: 'plate', plates: 'plate',
  bowl: 'bowl', bowls: 'bowl',
  katori: 'katori', katoris: 'katori', katoras: 'katori',
  cup: 'cup', cups: 'cup',
  glass: 'glass', glasses: 'glass',
  slice: 'slice', slices: 'slice',
  spoon: 'spoon', spoons: 'spoon', tbsp: 'spoon', tablespoon: 'spoon', tablespoons: 'spoon', tsp: 'spoon', teaspoon: 'spoon', teaspoons: 'spoon',
  serving: 'serving', servings: 'serving',
  handful: 'handful', handfuls: 'handful',
}

/** Weights and volumes: the typed number is the amount, in grams or millilitres. */
const MEASURES: Record<string, { unit: 'g' | 'ml'; times: number }> = Object.fromEntries([
  ...['g', 'gm', 'gms', 'gr', 'gram', 'grams', 'gramme', 'grammes'].map((w) => [w, { unit: 'g', times: 1 }]),
  ...['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'].map((w) => [w, { unit: 'g', times: 1000 }]),
  ...['ml', 'mls', 'millilitre', 'millilitres', 'milliliter', 'milliliters'].map((w) => [w, { unit: 'ml', times: 1 }]),
  ...['l', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters'].map((w) => [w, { unit: 'ml', times: 1000 }]),
])

/** Foods named after gram, the pulse: "gram flour" (besan), "gram dal". */
const GRAM_FOODS = new Set(['flour', 'dal', 'daal'])

// Words between foods eaten separately. "rajma chawal" has none, so it stays one item; the
// food table's alias splits a combined dish where it should.
const SEPARATORS = /\s*(?:,|;|\n|\+|&|\band\b|\bwith\b|\baur\b|\bplus\b|\bthen\b)\s*/

/** 0.3 kg is 300 g, not 300.00000000000006. */
const inUnits = (n: number, times: number): number => Math.round(n * times * 10) / 10

const quantity = (word: string | undefined): number | null => {
  if (!word) return null
  if (/^\d+(\.\d+)?$/.test(word)) return Number(word)
  const fraction = /^(\d+)\/(\d+)$/.exec(word)
  if (fraction && Number(fraction[2]) > 0) return Number(fraction[1]) / Number(fraction[2])
  return NUMBER_WORDS[word] ?? null
}

const cleanup = (text: string): string =>
  text.toLowerCase().replace(/[“”"'()!?]/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/(\d)\s*(?=[a-z])/g, '$1 ').replace(/\s+/g, ' ').trim()

/** One piece of the meal: "2 rotis", "half plate rice", "aloo paratha 2", "a cup of chai". */
export const parsePiece = (piece: string): ParsedItem | null => {
  const words = cleanup(piece).split(' ').filter(Boolean)
  let qty: number | null = null
  let unit: string | null = null

  // Leading: [qty] [unit] [of] name
  const lead = quantity(words[0])
  if (lead !== null && words.length > 1) {
    qty = lead
    words.shift()
  }
  // A weight or volume only after a number: "gram flour" and "black gram" are foods, and so is
  // "2 gram flour chilla" (two of them); "100 gram flour" is too many to be a count, so it's 100 g.
  const gramFood = qty !== null && qty <= 10 && words[0] === 'gram' && GRAM_FOODS.has(words[1] ?? '')
  const leadMeasure = qty !== null && words.length > 1 && !gramFood ? MEASURES[words[0]] : undefined
  // With no dish word after it, gram flour is eaten by weight ("5 gram flour" is 5 g of besan), and
  // a count of gram dal may be grams too, so that row is flagged.
  const bare = gramFood && words.length === 2
  if (bare && words[1] === 'flour') unit = 'g'
  const guessed = bare && words[1] !== 'flour'
  if (leadMeasure && qty !== null) {
    words.shift()
    if (words[0] === 'of' && words.length > 1) words.shift()
    qty = inUnits(qty, leadMeasure.times)
    unit = leadMeasure.unit
  }
  else if (words.length > 1 && UNITS[words[0]]) {
    unit = UNITS[words.shift() as string]
    if (words[0] === 'of' && words.length > 1) words.shift()
  }
  // Trailing: name [qty] [unit], when nothing led.
  if (qty === null && words.length > 1) {
    const last = words[words.length - 1]
    const lastUnit = UNITS[last]
    const lastMeasure = MEASURES[last]
    const beforeUnit = quantity(words[words.length - 2])
    if (lastMeasure && beforeUnit !== null && words.length > 2) {
      unit = lastMeasure.unit
      qty = inUnits(beforeUnit, lastMeasure.times)
      words.splice(-2)
    }
    else if (lastUnit && beforeUnit !== null && words.length > 2) {
      unit ??= lastUnit
      qty = beforeUnit
      words.splice(-2)
    }
    else {
      const last = quantity(words[words.length - 1])
      if (last !== null) {
        qty = last
        words.pop()
      }
    }
  }

  const name = words.join(' ').trim()
  if (!name || UNITS[name] || MEASURES[name] || quantity(name) !== null) return null
  return { name, qty: qty !== null && qty > 0 ? qty : 1, unit, ...(guessed ? { guessed: true as const } : {}) }
}

/** The whole meal, at most 20 items (the server's cap), in the order typed. */
export const parseMeal = (text: string): ParsedItem[] =>
  text
    .slice(0, MAX_TEXT)
    // "1,000 g rice" is one number, not "1" and "000 g rice"; "2 roti, 1 dal" still splits.
    .replace(/\b\d{1,3}(?:,\d{3})+\b/g, (n) => n.replace(/,/g, ''))
    .split(SEPARATORS)
    .map(parsePiece)
    .filter((item): item is ParsedItem => item !== null)
    .slice(0, 20)
