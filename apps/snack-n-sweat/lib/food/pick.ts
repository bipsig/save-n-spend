// Hands the dish picker's choice back to the entry screen: which row it replaces (or `new` for
// an added one) and the item picked.
import { create } from 'zustand'
import type { DraftItem } from './items'

interface PickState {
  forKey: string | null
  picked: DraftItem | null
  open: (forKey: string) => void
  deliver: (item: DraftItem) => void
  clear: () => void
}

export const usePick = create<PickState>((set) => ({
  forKey: null,
  picked: null,
  open: (forKey) => set({ forKey, picked: null }),
  deliver: (item) => set({ picked: item }),
  clear: () => set({ forKey: null, picked: null }),
}))

/** The rows after a pick: the row it was for replaced in place, or the pick added at the end. */
export const applyPick = (items: DraftItem[], forKey: string, picked: DraftItem): DraftItem[] =>
  items.some((i) => i.key === forKey) ? items.map((i) => (i.key === forKey ? picked : i)) : [...items, picked]
