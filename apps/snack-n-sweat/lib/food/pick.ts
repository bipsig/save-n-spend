// Hands the dish picker's choice back to the entry screen: which row it replaces (or `new` for
// an added one) and the item picked.
import { create } from 'zustand'
import { searchFoods, type FoodIndex } from '@/lib/api/data/findFood'
import type { Food } from '@snack-n-sweat/types'
import { defaultUnit, forWeight, isMeasured, itemForFood, shortName, type DraftItem } from './items'

/** The row the picker was opened for: its name to search, and the amount typed for it. */
export type PickRow = Pick<DraftItem, 'name' | 'qty' | 'unit'>

interface PickState {
  forKey: string | null
  row: PickRow | null
  picked: DraftItem | null
  open: (forKey: string, row?: PickRow | null) => void
  deliver: (item: DraftItem) => void
  clear: () => void
}

export const usePick = create<PickState>((set) => ({
  forKey: null,
  row: null,
  picked: null,
  open: (forKey, row = null) => set({ forKey, row, picked: null }),
  deliver: (item) => set({ picked: item }),
  clear: () => set({ forKey: null, row: null, picked: null }),
}))

/** The rows after a pick: the row it was for replaced in place, or the pick added at the end. */
export const applyPick = (items: DraftItem[], forKey: string, picked: DraftItem): DraftItem[] =>
  items.some((i) => i.key === forKey) ? items.map((i) => (i.key === forKey ? picked : i)) : [...items, picked]

/** A food as offered for a row: at the row's typed weight or volume ("150 g muesli" stays 150 g),
 *  else at its usual portion. */
export const pickedFor = (food: Food, row: PickRow | null, index: FoodIndex): DraftItem =>
  row && isMeasured(row.unit)
    ? itemForFood(forWeight(food, index), shortName(food), row.qty, row.unit, index.table.portions)
    : itemForFood(food, shortName(food), 1, defaultUnit(food), index.table.portions)

/** The picker's results: the whole search, else each of its words from the last, where the dish
 *  usually is ("high protein museli" finds muesli). `byWord` says which. */
export const searchDishes = (query: string, index: FoodIndex, limit = 20): { foods: Food[]; byWord: boolean } => {
  const whole = searchFoods(query, index, limit)
  if (whole.length > 0) return { foods: whole, byWord: false }
  const words = query.trim().split(/\s+/).filter((w) => w.length >= 3)
  if (words.length < 2) return { foods: [], byWord: false }
  const out = new Map<string, Food>()
  for (const w of words.reverse()) for (const f of searchFoods(w, index, limit)) if (out.size < limit) out.set(f.id, f)
  return { foods: [...out.values()], byWord: out.size > 0 }
}
