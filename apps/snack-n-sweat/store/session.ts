// Who is signed in: the token pair (mirrored into the keychain) and the user. Free of any
// client import, so the client can read it without an import cycle.
import { create } from 'zustand'
import * as secure from '@/lib/secure'
import * as offlineCache from '@/lib/offlineCache'
import { tokenOwner } from '@/lib/api/tokenOwner'
import { clearFeedbackFor } from '@/store/feedback'
import { useRequestLog } from '@/store/requestLog'
import type { TokenPair, User } from '@snack-n-sweat/types'

/** loading = reading the keychain or checking the saved tokens; guest = signed out. */
type Status = 'loading' | 'authed' | 'guest'

interface SessionState {
  status: Status
  tokens: TokenPair | null
  user: User | null
  /** False when a newer notice is out: the app shows it before anything else. */
  consentCurrent: boolean
  /** May triage reports (SNW_TRIAGE_USER_IDS on the server, read by GET /me and sign-in). More's Triage row. */
  canTriage: boolean
  hydrate: () => Promise<void>
  signIn: (reply: TokenPair & { user: User; consentCurrent: boolean; canTriage?: boolean }) => Promise<void>
  /** A refresh or a password change hands back a new pair. */
  setTokens: (pair: TokenPair) => Promise<void>
  setUser: (user: User, consentCurrent?: boolean) => void
  signOut: () => Promise<void>
}

export const useSession = create<SessionState>((set, get) => ({
  status: 'loading',
  tokens: null,
  user: null,
  consentCurrent: true,
  canTriage: false,

  // Saved tokens stay `loading` until the boot flow's GET /me confirms them.
  hydrate: async () => {
    let tokens: TokenPair | null
    try {
      tokens = await secure.getTokens()
    }
    catch {
      // An unreadable keychain is a lost session: clear what can be cleared and open Welcome.
      await Promise.allSettled([secure.clearTokens(), offlineCache.clearAll()])
      set({ status: 'guest', tokens: null, user: null, consentCurrent: true, canTriage: false })
      return
    }
    set(tokens ? { tokens } : { status: 'guest', tokens: null, user: null })
  },

  signIn: async ({ accessToken, refreshToken, user, consentCurrent, canTriage = false }) => {
    await secure.setTokens({ accessToken, refreshToken })
    // The saved copy of GET /me, as if it had been read: a relaunch while the server is paused
    // or away then opens on saved copies instead of the gate. Owner = the token's sub = the user.
    await offlineCache.write('/me', { user }, user._id)
    set({ tokens: { accessToken, refreshToken }, user, consentCurrent, canTriage, status: 'authed' })
  },

  setTokens: async (pair) => {
    await secure.setTokens(pair)
    set({ tokens: pair })
  },

  setUser: (user, consentCurrent = get().consentCurrent) => set({ user, consentCurrent, status: 'authed' }),

  // Idempotent: a failed refresh and a sign-out tap may both call it. Saved copies go before
  // Welcome shows; they are keyed by user anyway.
  // The phone's request log goes too: the next account's calls aren't this one's. So do the
  // account's report draft and seen marks (store/feedback). The user isn't loaded yet when a
  // refused refresh signs out at launch (a closed account), so the token names the owner then.
  signOut: async () => {
    const userId = get().user?._id ?? tokenOwner(get().tokens?.accessToken)
    await secure.clearTokens()
    await offlineCache.clearAll()
    useRequestLog.getState().clear()
    if (userId) await clearFeedbackFor(userId)
    set({ status: 'guest', tokens: null, user: null, consentCurrent: true, canTriage: false })
  },
}))
