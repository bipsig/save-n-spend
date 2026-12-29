// Whether the last request reached the server, and whether Snack n Sweat said it is paused.
// Flipped by the client, the one place that knows. Free of any client import.
import { create } from 'zustand'
import { HEALTH_URL } from '@/lib/api/base'

/** How often to re-check while offline or paused. Not tighter: the server may be why. */
const RECHECK_MS = 30_000

interface ConnectivityState {
  offline: boolean
  /** The server answered 503 `paused`: show the saved copy dimmed, writes off (design 2.1). */
  paused: boolean
  reportOnline: () => void
  reportOffline: () => void
  reportPaused: (paused: boolean) => void
  /** The app came on screen or left it (the root layout reports AppState). */
  setForeground: (on: boolean) => void
}

/** `/snw/health` says the database is open, so the gate on /api has stopped answering paused. */
export const healthSaysReady = (status: number, text: string): boolean => {
  if (status !== 200) return false
  try {
    return (JSON.parse(text) as { db?: unknown }).db === 'connected'
  }
  catch {
    return false
  }
}

let recheck: ReturnType<typeof setInterval> | null = null

const stopRecheck = () => {
  if (recheck) clearInterval(recheck)
  recheck = null
}

// While paused and on screen only: a backgrounded app polls nothing, and coming back checks at once.
let pausedRecheck: ReturnType<typeof setInterval> | null = null
let foreground = true

const stopPausedRecheck = () => {
  if (pausedRecheck) clearInterval(pausedRecheck)
  pausedRecheck = null
}

export const useConnectivity = create<ConnectivityState>((set, get) => {
  const checkPaused = () => {
    fetch(HEALTH_URL).then(
      async (res) => {
        if (healthSaysReady(res.status, await res.text())) get().reportPaused(false)
      },
      () => {},
    )
  }

  const startPausedRecheck = () => {
    if (pausedRecheck || !foreground) return
    pausedRecheck = setInterval(checkPaused, RECHECK_MS)
  }

  return {
    offline: false,
    paused: false,

    reportOnline: () => {
      stopRecheck()
      if (get().offline) set({ offline: false })
    },

    reportOffline: () => {
      if (!get().offline) set({ offline: true })
      recheck ??= setInterval(() => {
        fetch(HEALTH_URL).then(() => get().reportOnline(), () => {})
      }, RECHECK_MS)
    },

    reportPaused: (paused) => {
      if (paused) startPausedRecheck()
      else stopPausedRecheck()
      if (get().paused !== paused) set({ paused })
    },

    setForeground: (on) => {
      if (foreground === on) return
      foreground = on
      if (!on) return stopPausedRecheck()
      if (!get().paused) return
      checkPaused()
      startPausedRecheck()
    },
  }
})
