// Whether the last request reached the server, and whether Snack n Sweat said it is paused.
// Flipped by the client, the one place that knows. Free of any client import.
import { create } from 'zustand'
import { HEALTH_URL } from '@/lib/api/base'

/** How often to re-check while offline. Not tighter: the server may be why we're offline. */
const RECHECK_MS = 30_000

interface ConnectivityState {
  offline: boolean
  /** The server answered 503 `paused`: show the saved copy dimmed, writes off (design 2.1). */
  paused: boolean
  reportOnline: () => void
  reportOffline: () => void
  reportPaused: (paused: boolean) => void
}

let recheck: ReturnType<typeof setInterval> | null = null

const stopRecheck = () => {
  if (recheck) clearInterval(recheck)
  recheck = null
}

export const useConnectivity = create<ConnectivityState>((set, get) => ({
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
    if (get().paused !== paused) set({ paused })
  },
}))
