// Launch: read the saved tokens and settings, wait for the server, then confirm the session
// with GET /me. Offline or paused with a saved copy of /me, the app opens on saved copies
// (Today shows the paused strip). A refused session ends; no answer and no saved copy keeps the
// tokens and shows the gate's "Try again", so a cold server never looks like being signed out.
import { get } from '@/lib/api/client'
import { ApiError } from '@/lib/api/error'
import type { MeReply } from '@snack-n-sweat/types'
import type { TriageFlag } from '@/lib/api/contract'
import { consentCurrentFor } from '@/lib/notice'
import { useSession } from '@/store/session'
import { useReminders } from '@/store/reminders'
import { useRequestLog } from '@/store/requestLog'
import { useSettings } from '@/store/settings'
import { useWake } from '@/store/wake'
import { useTour } from '@/store/tour'
import { useWhatsNew } from '@/store/whatsNew'

let running: Promise<void> | null = null

const run = async (): Promise<void> => {
  if (useSession.getState().status === 'loading' && !useSession.getState().tokens) {
    await Promise.all([
      useSession.getState().hydrate(),
      useSettings.getState().hydrate(),
      useRequestLog.getState().hydrate(),
      // The tour reads whether this is a fresh install from the What's new store.
      useWhatsNew.getState().hydrate().then(() => useTour.getState().hydrate()),
      useReminders.getState().hydrate(),
    ])
  }
  await useWake.getState().probe()
  if (!useSession.getState().tokens || useSession.getState().user) return
  try {
    const { user, canTriage } = await get<MeReply & TriageFlag>('/me')
    // Before setUser makes the session authed, so a triager's deep link to Triage isn't sent home.
    useSession.setState({ canTriage: canTriage === true })
    useSession.getState().setUser(user, consentCurrentFor(user.consent.noticeVersion))
  }
  catch (err) {
    if (err instanceof ApiError && err.status === 401) return // the client already signed out
    // A 503 paused from any call means paused, not unreachable: with its database away, the
    // server's /snw/health still answers 200 (db connecting) while /me answers paused. With
    // nothing saved, the gate shows its paused screen.
    if (err instanceof ApiError && err.paused) useWake.setState({ phase: 'paused' })
    else if (useWake.getState().phase !== 'paused') useWake.setState({ phase: 'unreachable' })
  }
}

/** Safe to call again (the gate's Try again): later calls share the first one's work. */
export const boot = (): Promise<void> => (running ??= run().finally(() => {
  running = null
}))
