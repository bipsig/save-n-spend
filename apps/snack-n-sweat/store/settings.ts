// This phone's own settings: privacy mode, the short peek that shows figures for a moment, and
// whether the hidden Diagnostics screen is switched on.
// Snack n Sweat's own key, so Save n Spend's privacy mode does nothing here (design 2.1).
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'

const KEY = 'snw.settings'

/** Long enough to read a screen, short enough that a phone put down masks itself again. */
export const PEEK_MS = 10_000

type Saved = { privacyMode: boolean; diagnostics: boolean }

interface SettingsState extends Saved {
  /** Not saved: a relaunch during a peek must come back masked. */
  peeking: boolean
  hydrate: () => Promise<void>
  setPrivacyMode: (on: boolean) => void
  setDiagnostics: (on: boolean) => void
  peek: () => void
  hide: () => void
}

let peekTimer: ReturnType<typeof setTimeout> | null = null

const save = (saved: Saved): void => {
  void SecureStore.setItemAsync(KEY, JSON.stringify(saved)).catch(() => {})
}

export const useSettings = create<SettingsState>((set, get) => ({
  privacyMode: false,
  diagnostics: false,
  peeking: false,

  hydrate: async () => {
    try {
      const saved = JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '{}') as { privacyMode?: unknown; diagnostics?: unknown }
      if (typeof saved.privacyMode === 'boolean') set({ privacyMode: saved.privacyMode })
      if (typeof saved.diagnostics === 'boolean') set({ diagnostics: saved.diagnostics })
    }
    catch {
      // An unreadable setting is the default; the next change writes it again.
    }
  },

  setPrivacyMode: (on) => {
    get().hide()
    set({ privacyMode: on })
    save({ privacyMode: on, diagnostics: get().diagnostics })
  },

  setDiagnostics: (on) => {
    set({ diagnostics: on })
    save({ privacyMode: get().privacyMode, diagnostics: on })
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
