// This phone's own settings: privacy mode, the short peek that shows figures for a moment,
// whether the hidden Diagnostics screen is switched on, App lock with its delay, and which view
// Progress opens on (SNW-69).
// Snack n Sweat's own key, so Save n Spend's privacy mode does nothing here (design 2.1).
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'

const KEY = 'snw.settings'

/** Long enough to read a screen, short enough that a phone put down masks itself again. */
export const PEEK_MS = 10_000

/** Seconds away from the app before it locks again; `0` locks on any trip out. */
export const AUTO_LOCK_DELAYS = [0, 60, 300] as const
export type AutoLockSeconds = (typeof AUTO_LOCK_DELAYS)[number]

export const autoLockLabel = (seconds: AutoLockSeconds): string =>
  seconds === 0 ? 'Immediately' : seconds === 60 ? 'After 1 min' : 'After 5 min'

export type ProgressView = 'days' | 'weight' | 'nutrients' | 'exercises'

type Saved = { privacyMode: boolean; diagnostics: boolean; appLock: boolean; autoLockSeconds: AutoLockSeconds; progressView: ProgressView; readMeals: boolean }

const DEFAULTS: Saved = { privacyMode: false, diagnostics: false, appLock: false, autoLockSeconds: 60, progressView: 'days', readMeals: true }

interface SettingsState extends Saved {
  /** Not saved: a relaunch during a peek must come back masked. */
  peeking: boolean
  /** Whether the saved copy has been read, so the lock's launch decision isn't made on defaults. */
  hydrated: boolean
  hydrate: () => Promise<void>
  setPrivacyMode: (on: boolean) => void
  setDiagnostics: (on: boolean) => void
  setAppLock: (on: boolean) => void
  setAutoLockSeconds: (seconds: AutoLockSeconds) => void
  setProgressView: (view: ProgressView) => void
  /** "Read meals with Apple Intelligence" (design 2.8): on by default where the model runs. */
  setReadMeals: (on: boolean) => void
  peek: () => void
  hide: () => void
}

let peekTimer: ReturnType<typeof setTimeout> | null = null

export const useSettings = create<SettingsState>((set, get) => {
  const change = (next: Partial<Saved>): void => {
    set(next)
    const { privacyMode, diagnostics, appLock, autoLockSeconds, progressView, readMeals } = get()
    const saved: Saved = { privacyMode, diagnostics, appLock, autoLockSeconds, progressView, readMeals }
    void SecureStore.setItemAsync(KEY, JSON.stringify(saved)).catch(() => {})
  }
  return {
    ...DEFAULTS,
    peeking: false,
    hydrated: false,

    hydrate: async () => {
      try {
        const saved = JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '{}') as Partial<Record<keyof Saved, unknown>>
        if (typeof saved.privacyMode === 'boolean') set({ privacyMode: saved.privacyMode })
        if (typeof saved.diagnostics === 'boolean') set({ diagnostics: saved.diagnostics })
        if (typeof saved.appLock === 'boolean') set({ appLock: saved.appLock })
        if (typeof saved.readMeals === 'boolean') set({ readMeals: saved.readMeals })
        const delay = AUTO_LOCK_DELAYS.find((d) => d === saved.autoLockSeconds)
        if (delay !== undefined) set({ autoLockSeconds: delay })
        if (saved.progressView === 'days' || saved.progressView === 'weight' || saved.progressView === 'nutrients' || saved.progressView === 'exercises') set({ progressView: saved.progressView })
      }
      catch {
        // An unreadable setting is the default; the next change writes it again.
      }
      set({ hydrated: true })
    },

    setPrivacyMode: (on) => {
      get().hide()
      change({ privacyMode: on })
    },
    setDiagnostics: (on) => change({ diagnostics: on }),
    setAppLock: (on) => change({ appLock: on }),
    setAutoLockSeconds: (seconds) => change({ autoLockSeconds: seconds }),
    setProgressView: (view) => change({ progressView: view }),
    setReadMeals: (on) => change({ readMeals: on }),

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
  }
})

export const isMasked = (privacyMode: boolean, peeking: boolean): boolean => privacyMode && !peeking
