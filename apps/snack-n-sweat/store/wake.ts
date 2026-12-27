// Is the server awake yet? Render's free tier sleeps when idle and the first request pays for
// the boot, so nothing else talks to the API until this says it answered. Save n Spend's
// pattern, its own code.
import { create } from 'zustand'
import { HEALTH_URL } from '@/lib/api/base'
import { useConnectivity } from '@/store/connectivity'

/**
 * `probing` — the first ping, behind the splash; nothing paints.
 * `waking` — no answer yet: the "Waking the server" screen.
 * `awake` — it answered; the app renders.
 * `paused` — the server answered 503 `paused`: Snack n Sweat is switched off there
 *   (SNW_ENABLED off, or its database not ready). Not retried: waiting won't change it.
 * `unreachable` — the budget ran out (a very slow boot and no signal look the same).
 */
export type WakePhase = 'probing' | 'waking' | 'awake' | 'paused' | 'unreachable'

const FIRST_ATTEMPT_MS = 2_500
const RETRY_ATTEMPT_MS = 8_000
const BUDGET_MS = 60_000
const GAP_MS = 1_200

interface WakeState {
  phase: WakePhase
  attempt: number
  /** Safe to call any number of times: later calls await the first one's work. */
  probe: () => Promise<void>
  retry: () => Promise<void>
  /** Render the app anyway (on saved copies). */
  proceedAnyway: () => void
}

export type Ping = 'up' | 'paused' | 'none'

/** What a /snw/health reply says. Any answer means a process is listening; only snw-api's
 *  own 503 `paused` body means Snack n Sweat is off. Render's waking page is a 502/503 that
 *  isn't the API's JSON, so it reads as up: the gateway answered, the app's reads handle it. */
export const readPing = (status: number, text: string): Ping => {
  if (status !== 503) return 'up'
  try {
    return (JSON.parse(text) as { code?: unknown }).code === 'paused' ? 'paused' : 'up'
  }
  catch {
    return 'up'
  }
}

export const ping = async (timeoutMs: number): Promise<Ping> => {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), timeoutMs)
  try {
    const res = await fetch(HEALTH_URL, { method: 'GET', signal: abort.signal })
    return readPing(res.status, await res.text())
  }
  catch {
    return 'none'
  }
  finally {
    clearTimeout(timer)
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

let inFlight: Promise<void> | null = null

export const useWake = create<WakeState>((set, get) => {
  const answered = (result: Ping): boolean => {
    if (result === 'none') return false
    useConnectivity.getState().reportPaused(result === 'paused')
    set({ phase: result === 'paused' ? 'paused' : 'awake' })
    return true
  }

  const run = async () => {
    const startedAt = Date.now()
    if (answered(await ping(FIRST_ATTEMPT_MS))) return
    if (get().phase !== 'probing' && get().phase !== 'waking') return
    set({ phase: 'waking', attempt: 1 })
    while (Date.now() - startedAt < BUDGET_MS) {
      await sleep(GAP_MS)
      if (get().phase !== 'waking') return
      set({ attempt: get().attempt + 1 })
      if (answered(await ping(RETRY_ATTEMPT_MS))) return
    }
    set({ phase: 'unreachable' })
  }

  const start = () => (inFlight ??= run().finally(() => {
    inFlight = null
  }))

  return {
    phase: 'probing',
    attempt: 0,
    probe: () => (get().phase === 'awake' ? Promise.resolve() : start()),
    retry: () => {
      set({ phase: 'waking', attempt: 0 })
      return start()
    },
    proceedAnyway: () => set({ phase: 'awake' }),
  }
})
