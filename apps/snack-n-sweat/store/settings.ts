// This phone's own settings: privacy mode, and the short peek that shows figures for a moment.
// Snack n Sweat's own key, so Save n Spend's privacy mode does nothing here (design 2.1).
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'

const KEY = 'snw.settings'

/** Long enough to read a screen, short enough that a phone put down masks itself again. */
export const PEEK_MS = 10_000

interface SettingsState {
  privacyMode: boolean
  /** Not saved: a relaunch during a peek must come back masked. */
  peeking: boolean
  hydrate: () => Promise<void>
  setPrivacyMode: (on: boolean) => void
  peek: () => void
  hide: () => void
}

let peekTimer: ReturnType<typeof setTimeout> | null = null

export const useSettings = create<SettingsState>((set, get) => ({
  privacyMode: false,
  peeking: false,

  hydrate: async () => {
    try {
      const saved = JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '{}') as { privacyMode?: unknown }
      if (typeof saved.privacyMode === 'boolean') set({ privacyMode: saved.privacyMode })
    }
    catch {
      // An unreadable setting is the default; the next change writes it again.
    }
  },

  setPrivacyMode: (on) => {
    get().hide()
    set({ privacyMode: on })
    void SecureStore.setItemAsync(KEY, JSON.stringify({ privacyMode: on })).catch(() => {})
  },

  peek: () => {
    if (peekTimer) clearTimeout(peekTimer)
    set({ peeking: true })
    peekTimer = setTimeout(() => {
      peekTimer = null
      set({ peeking: false })
    }, PEEK_MS)
  },

  hide: () => {
    if (peekTimer) clearTimeout(peekTimer)
    peekTimer = null
    if (get().peeking) set({ peeking: false })
  },
}))

export const isMasked = (privacyMode: boolean, peeking: boolean): boolean => privacyMode && !peeking
