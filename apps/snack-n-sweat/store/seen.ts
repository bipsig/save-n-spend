// What this phone has hidden for each account (SNW-59): Today's Get started card. Per account,
// in SecureStore like store/settings, so a SideStore update doesn't bring a hidden card back.
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'

export const seenKey = (userId: string): string => `snw.seen.${userId}`

type Saved = { getStartedHidden: boolean }
const DEFAULTS: Saved = { getStartedHidden: false }

interface SeenState extends Saved {
  /** Whose values these are; null until the first hydrate. */
  userId: string | null
  hydrate: (userId: string) => Promise<void>
  hideGetStarted: () => void
}

const read = async (userId: string): Promise<Saved> => {
  try {
    const stored = JSON.parse((await SecureStore.getItemAsync(seenKey(userId))) ?? 'null') as Partial<Saved> | null
    return { getStartedHidden: stored?.getStartedHidden === true }
  }
  catch {
    return DEFAULTS
  }
}

let wanted: string | null = null

export const useSeen = create<SeenState>((set, get) => ({
  ...DEFAULTS,
  userId: null,

  hydrate: async (userId) => {
    if (get().userId === userId) return
    wanted = userId
    const saved = await read(userId)
    // A switch of account while this read ran: the later one wins.
    if (wanted === userId) set({ ...saved, userId })
  },

  // The card goes at once; the write follows.
  hideGetStarted: () => {
    const { userId } = get()
    set({ getStartedHidden: true })
    if (userId) void SecureStore.setItemAsync(seenKey(userId), JSON.stringify({ getStartedHidden: true })).catch(() => {})
  },
}))
