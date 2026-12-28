// Launch: read the saved tokens, wait for the server, then confirm the session with GET /me.
// Offline with a saved copy of /me, the app opens on saved copies. A refused session ends;
// no answer and no saved copy keeps the tokens and shows the gate's "Try again", so a cold
// server never looks like being signed out.
import { get } from '@/lib/api/client'
import { ApiError } from '@/lib/api/error'
import type { MeReply } from '@/lib/api/contract'
import { useSession } from '@/store/session'
import { useWake } from '@/store/wake'
import { consentCurrentFor } from '@/lib/notice'

let running: Promise<void> | null = null

const run = async (): Promise<void> => {
  if (useSession.getState().status === 'loading' && !useSession.getState().tokens) await useSession.getState().hydrate()
  await useWake.getState().probe()
  if (!useSession.getState().tokens || useSession.getState().user) return
  try {
    const { user } = await get<MeReply>('/me')
    useSession.getState().setUser(user, consentCurrentFor(user.consent.noticeVersion))
  }
  catch (err) {
    if (err instanceof ApiError && err.status === 401) return // the client already signed out
    useWake.setState({ phase: 'unreachable' })
  }
}

/** Safe to call again (the gate's Try again): later calls share the first one's work. */
export const boot = (): Promise<void> => (running ??= run().finally(() => {
  running = null
}))
