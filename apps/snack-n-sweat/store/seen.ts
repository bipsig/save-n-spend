// What this phone has hidden for each account: Today's Get started card (SNW-59), the weekly
// review card for one week (SNW-66), and dismissed notes by key (SNW-72's milestone note, and
// SNW-68's highlights after it). Per account, in SecureStore like store/settings, so a SideStore
// update doesn't bring a hidden card back.
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'
import { addDays } from '@/lib/days'

export const seenKey = (userId: string): string => `snw.seen.${userId}`

/** A × hides its key this long; the key changing brings the note back sooner (design 3.3). */
export const DISMISS_DAYS = 7
/** SecureStore values should stay under about 2 KB. */
export const MAX_DISMISSED = 40

type Saved = {
  getStartedHidden: boolean
  /** The Monday of the week whose card × hid; a newer week's × replaces it. */
  weekCardHidden: string | null
  /** Note key → the day its × was tapped. */
  dismissed: Record<string, string>
}
const DEFAULTS: Saved = { getStartedHidden: false, weekCardHidden: null, dismissed: {} }

/** The dismissals still in force on `today`: the last 7 days, newest 40. Pure. */
export const pruneDismissed = (dismissed: Record<string, string>, today: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(dismissed)
      .filter(([, day]) => typeof day === 'string' && day > addDays(today, -DISMISS_DAYS) && day <= today)
      .sort((a, b) => b[1].localeCompare(a[1]))
      .slice(0, MAX_DISMISSED),
  )

interface SeenState extends Saved {
  /** Whose values these are; null until the first hydrate. */
  userId: string | null
  hydrate: (userId: string) => Promise<void>
  hideGetStarted: () => void
  hideWeekCard: (start: string) => void
  dismiss: (keys: string | readonly string[], today: string) => void
}

const read = async (userId: string): Promise<Saved> => {
  try {
    const stored = JSON.parse((await SecureStore.getItemAsync(seenKey(userId))) ?? 'null') as Partial<Saved> | null
    return {
      getStartedHidden: stored?.getStartedHidden === true,
      weekCardHidden: typeof stored?.weekCardHidden === 'string' ? stored.weekCardHidden : null,
      dismissed: stored?.dismissed && typeof stored.dismissed === 'object' ? stored.dismissed : {},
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
    const { userId, getStartedHidden, weekCardHidden, dismissed } = get()
    const saved: Saved = { getStartedHidden, weekCardHidden, dismissed }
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
    dismiss: (keys, today) => {
      const now = Object.fromEntries((typeof keys === 'string' ? [keys] : keys).map((k) => [k, today]))
      save({ dismissed: pruneDismissed({ ...get().dismissed, ...now }, today) })
    },
  }
})
