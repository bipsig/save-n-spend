// Whether this phone has seen the welcome tour (SNW-59): the first launch opens Welcome on slide
// 1, every later signed-out launch on the last slide. SecureStore, as store/whatsNew, so a
// SideStore update (a delete and reinstall that keeps the Keychain) doesn't show it again.
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'
import { useWhatsNew } from '@/store/whatsNew'

const KEY = 'snw.tour'

interface TourState {
  seen: boolean
  hydrated: boolean
  /** After store/whatsNew's hydrate, whose `freshInstall` says whether the app ran here before. */
  hydrate: () => Promise<void>
  markSeen: () => void
}

let hydrating: Promise<void> | null = null

const save = (seen: boolean) => {
  void SecureStore.setItemAsync(KEY, JSON.stringify({ seen })).catch(() => {})
}

export const useTour = create<TourState>((set, get) => ({
  seen: false,
  hydrated: false,

  hydrate: () => (hydrating ??= (async () => {
    let raw: string | null
    try {
      raw = await SecureStore.getItemAsync(KEY)
    }
    catch {
      // A keychain that can't be read skips the tour rather than show it on every launch.
      set({ seen: true, hydrated: true })
      return
    }
    try {
      const stored = JSON.parse(raw ?? 'null') as { seen?: unknown } | null
      if (typeof stored?.seen === 'boolean') {
        set({ seen: stored.seen, hydrated: true })
        return
      }
    }
    catch {
      // Unparseable: treated as never written.
    }
    // First launch with this store. A phone that ran an earlier version knows the app already.
    // Written now, so a launch that quits on slide 1 still starts on slide 1 next time even
    // though store/whatsNew has written its own key by then.
    const seen = !useWhatsNew.getState().freshInstall
    set({ seen, hydrated: true })
    save(seen)
  })()),

  markSeen: () => {
    if (get().seen) return
    set({ seen: true })
    save(true)
  },
}))

/** For tests: forget the hydration, as a relaunch would. */
export const resetTourForTests = (): void => {
  hydrating = null
  useTour.setState({ seen: false, hydrated: false })
}
