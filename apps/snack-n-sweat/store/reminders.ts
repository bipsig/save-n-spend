// Which reminders are on, kept on this phone (ruling Q13): notifications are per phone, and
// nothing new is kept on the server. In SecureStore, as the other settings are, so a SideStore
// reinstall (which wipes files and keeps the keychain) keeps them.
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'
import { NO_REMINDERS, REMINDER_KEYS, type ReminderKey, type ReminderPrefs } from '@/lib/reminders'

const KEY = 'snw.reminders'

interface RemindersState {
  prefs: ReminderPrefs
  hydrated: boolean
  hydrate: () => Promise<void>
  set: (key: ReminderKey, on: boolean) => void
  /** All off, for switches iOS no longer allows. */
  clear: () => void
}

export const useReminders = create<RemindersState>((set, get) => ({
  prefs: NO_REMINDERS,
  hydrated: false,

  hydrate: async () => {
    try {
      const saved = JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '{}') as Partial<Record<ReminderKey, unknown>>
      const prefs = { ...NO_REMINDERS }
      for (const k of REMINDER_KEYS) if (saved[k] === true) prefs[k] = true
      set({ prefs })
    }
    catch {
      // Unreadable reads as all off; the next switch writes it again.
    }
    set({ hydrated: true })
  },

  set: (key, on) => {
    const prefs = { ...get().prefs, [key]: on }
    set({ prefs })
    void SecureStore.setItemAsync(KEY, JSON.stringify(prefs)).catch(() => {})
  },

  clear: () => {
    if (!REMINDER_KEYS.some((k) => get().prefs[k])) return
    set({ prefs: NO_REMINDERS })
    void SecureStore.setItemAsync(KEY, JSON.stringify(NO_REMINDERS)).catch(() => {})
  },
}))
