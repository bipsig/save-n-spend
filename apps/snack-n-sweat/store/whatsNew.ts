// Which version's notes this phone has seen, for the post-update sheet and the NEW tag. Kept in
// SecureStore: a SideStore update is a delete and reinstall, which wipes the app's files but
// keeps its Keychain, so a file would not survive to the next version.
import { useMemo } from 'react'
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'
import { APP_VERSION } from '@/lib/api/base'
import { compareVersions, previousRelease, sheetFor, showsNewTag } from '@/lib/whatsNew'

const KEY = 'snw.whatsNew'

// Written by 0.1.x before this store existed: finding either means the app ran here before.
const PRIOR_USE_KEYS = ['snw.accessToken', 'snw.settings']

const usedBefore = async (): Promise<boolean> => {
  const found = await Promise.all(PRIOR_USE_KEYS.map((k) => SecureStore.getItemAsync(k).catch(() => null)))
  return found.some((v) => v !== null)
}

interface WhatsNewState {
  lastSeenVersion: string | null
  /** True for the launch that found no trace of an earlier install. */
  freshInstall: boolean
  hydrated: boolean
  /** Once at boot, before a session opens: the prior-use keys start being written then. */
  hydrate: (currentVersion?: string) => Promise<void>
  /** Never moves backwards. */
  markSeen: (version: string) => void
}

let hydrating: Promise<void> | null = null

const save = (lastSeenVersion: string) => {
  void SecureStore.setItemAsync(KEY, JSON.stringify({ lastSeenVersion })).catch(() => {})
}

export const useWhatsNew = create<WhatsNewState>((set, get) => ({
  lastSeenVersion: null,
  freshInstall: false,
  hydrated: false,

  hydrate: (currentVersion = APP_VERSION) => (hydrating ??= (async () => {
    let raw: string | null
    try {
      raw = await SecureStore.getItemAsync(KEY)
    }
    catch {
      // A keychain that can't be read shows no sheet and writes nothing (store/session clears it).
      set({ lastSeenVersion: currentVersion, freshInstall: true, hydrated: true })
      return
    }
    try {
      const stored = JSON.parse(raw ?? 'null') as { lastSeenVersion?: unknown } | null
      if (typeof stored?.lastSeenVersion === 'string') {
        set({ lastSeenVersion: stored.lastSeenVersion, hydrated: true })
        return
      }
    }
    catch {
      // Unparseable: treated as never written.
    }
    // First launch with this store. A phone that used the app before is upgrading from the
    // version just before this one, the closest guess there is; written down so a later
    // update still knows where this phone started.
    const upgrading = await usedBefore()
    const lastSeenVersion = upgrading ? (previousRelease(currentVersion)?.version ?? null) : currentVersion
    set({ lastSeenVersion, freshInstall: !upgrading, hydrated: true })
    if (lastSeenVersion) save(lastSeenVersion)
  })()),

  markSeen: (version) => {
    const seen = get().lastSeenVersion
    if (seen && compareVersions(version, seen) <= 0) return
    set({ lastSeenVersion: version })
    save(version)
  },
}))

/** For tests: forget the hydration, as a relaunch would. */
export const resetWhatsNewForTests = (): void => {
  hydrating = null
  useWhatsNew.setState({ lastSeenVersion: null, freshInstall: false, hydrated: false })
}

/** What a screen needs. Nothing shows until `hydrated`. */
export const useWhatsNewState = (currentVersion: string = APP_VERSION) => {
  const hydrated = useWhatsNew((s) => s.hydrated)
  const lastSeen = useWhatsNew((s) => s.lastSeenVersion)
  const freshInstall = useWhatsNew((s) => s.freshInstall)
  return useMemo(() => ({
    hydrated,
    lastSeen,
    showNewTag: hydrated && showsNewTag(currentVersion, lastSeen),
    sheet: hydrated ? sheetFor({ current: currentVersion, lastSeen, freshInstall }) : null,
  }), [hydrated, lastSeen, freshInstall, currentVersion])
}
