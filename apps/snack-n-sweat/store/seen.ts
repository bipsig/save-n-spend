// What this phone has hidden for each account: Today's Get started card (SNW-59) and the weekly
// review card for one week (SNW-66). Per account, in SecureStore like store/settings, so a
// SideStore update doesn't bring a hidden card back.
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'

export const seenKey = (userId: string): string => `snw.seen.${userId}`

type Saved = {
  getStartedHidden: boolean
  /** The Monday of the week whose card × hid; a newer week's × replaces it. */
  weekCardHidden: string | null
}
const DEFAULTS: Saved = { getStartedHidden: false, weekCardHidden: null }

interface SeenState extends Saved {
  /** Whose values these are; null until the first hydrate. */
  userId: string | null
  hydrate: (userId: string) => Promise<void>
  hideGetStarted: () => void
  hideWeekCard: (start: string) => void
}

const read = async (userId: string): Promise<Saved> => {
  try {
    const stored = JSON.parse((await SecureStore.getItemAsync(seenKey(userId))) ?? 'null') as Partial<Saved> | null
    return {
      getStartedHidden: stored?.getStartedHidden === true,
      weekCardHidden: typeof stored?.weekCardHidden === 'string' ? stored.weekCardHidden : null,
    }
  }
  catch {
    return DEFAULTS
  }
}

let wanted: string | null = null

export const useSeen = create<SeenState>((set, get) => {
  // The card goes at once; the write follows, with every saved value, so one card's write never
  // drops another's.
  const save = (patch: Partial<Saved>) => {
    set(patch)
    const { userId, getStartedHidden, weekCardHidden } = get()
    const saved: Saved = { getStartedHidden, weekCardHidden }
    if (userId) void SecureStore.setItemAsync(seenKey(userId), JSON.stringify(saved)).catch(() => {})
  }
  return {
    ...DEFAULTS,
    userId: null,

    hydrate: async (userId) => {
      if (get().userId === userId) return
      wanted = userId
      const saved = await read(userId)
      // A switch of account while this read ran: the later one wins.
      if (wanted === userId) set({ ...saved, userId })
    },

    hideGetStarted: () => save({ getStartedHidden: true }),
    hideWeekCard: (start) => save({ weekCardHidden: start }),
  }
})
