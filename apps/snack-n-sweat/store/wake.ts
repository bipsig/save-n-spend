// Is the server awake yet? Render's free tier sleeps when idle and the first request pays for
// the boot, so nothing else talks to the API until this says it answered. Save n Spend's
// pattern, its own code.
import { create } from 'zustand'
import { HEALTH_URL } from '@/lib/api/base'

/**
 * `probing` — the first ping, behind the splash; nothing paints.
 * `waking` — no answer yet: the "Waking the server" screen.
 * `awake` — it answered; the app renders.
 * `unreachable` — the budget ran out (a very slow boot and no signal look the same).
 */
export type WakePhase = 'probing' | 'waking' | 'awake' | 'unreachable'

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

/** Any status counts: the question is whether a process is listening. */
export const ping = async (timeoutMs: number): Promise<boolean> => {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), timeoutMs)
  try {
    await fetch(HEALTH_URL, { method: 'GET', signal: abort.signal })
    return true
  }
  catch {
    return false
  }
  finally {
    clearTimeout(timer)
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

let inFlight: Promise<void> | null = null

export const useWake = create<WakeState>((set, get) => {
  const run = async () => {
    const startedAt = Date.now()
    if (await ping(FIRST_ATTEMPT_MS)) return set({ phase: 'awake' })
    if (get().phase !== 'probing' && get().phase !== 'waking') return
    set({ phase: 'waking', attempt: 1 })
    while (Date.now() - startedAt < BUDGET_MS) {
      await sleep(GAP_MS)
      if (get().phase !== 'waking') return
      set({ attempt: get().attempt + 1 })
      if (await ping(RETRY_ATTEMPT_MS)) return set({ phase: 'awake' })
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
