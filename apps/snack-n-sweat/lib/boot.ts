// Launch: read the saved tokens and settings, wait for the server, then confirm the session
// with GET /me. Offline or paused with a saved copy of /me, the app opens on saved copies
// (Today shows the paused strip). A refused session ends; no answer and no saved copy keeps the
// tokens and shows the gate's "Try again", so a cold server never looks like being signed out.
import { get } from '@/lib/api/client'
import { ApiError } from '@/lib/api/error'
import type { MeReply } from '@/lib/api/contract'
import { consentCurrentFor } from '@/lib/notice'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { useWake } from '@/store/wake'

let running: Promise<void> | null = null

const run = async (): Promise<void> => {
  if (useSession.getState().status === 'loading' && !useSession.getState().tokens) {
    await Promise.all([useSession.getState().hydrate(), useSettings.getState().hydrate()])
  }
  await useWake.getState().probe()
  if (!useSession.getState().tokens || useSession.getState().user) return
  try {
    const { user } = await get<MeReply>('/me')
    useSession.getState().setUser(user, consentCurrentFor(user.consent.noticeVersion))
  }
  catch (err) {
    if (err instanceof ApiError && err.status === 401) return // the client already signed out
    // Paused with nothing saved stays on the gate's paused screen.
    if (useWake.getState().phase !== 'paused') useWake.setState({ phase: 'unreachable' })
  }
}

/** Safe to call again (the gate's Try again): later calls share the first one's work. */
export const boot = (): Promise<void> => (running ??= run().finally(() => {
  running = null
}))
