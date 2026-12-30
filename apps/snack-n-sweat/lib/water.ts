// The water tile (design 2.3, mockup 02): a tap adds a glass, a long press takes one off. Each
// tap shows at once; the writes go one at a time and only the latest count is sent after the
// one in flight, so fast taps never land out of order. Pure, so it's tested under node.

/** The server's bounds for one day (PUT /water/:day). */
export const MAX_GLASSES = 40

let settled: () => void = () => {}

/** Run after every queue empties. lib/reminderSchedule sets it, so this file stays free of
 *  native modules: the glass that reaches the water goal takes the rest of today's water
 *  reminders off the plan (SNW-71), and one taken off puts them back. */
export const onWaterSettled = (run: () => void): void => {
  settled = run
}

export const nextGlasses = (glasses: number, dir: 1 | -1): number => Math.min(MAX_GLASSES, Math.max(0, glasses + dir))

export type WaterQueue = {
  /** Sends `glasses` for `day` after whatever is in flight; a newer push replaces an unsent one. */
  push: (day: string, glasses: number) => void
}

export const createWaterQueue = (
  send: (day: string, glasses: number) => Promise<void>,
  /** A send failed: the rest of the queue is dropped, the screen goes back to the server's count. */
  onError: (err: unknown) => void,
  /** Nothing left to send. */
  onIdle: () => void,
): WaterQueue => {
  let wanted: { day: string; glasses: number } | null = null
  let busy = false
  const drain = async () => {
    busy = true
    while (wanted) {
      const next: { day: string; glasses: number } = wanted
      wanted = null
      try {
        await send(next.day, next.glasses)
      }
      catch (err) {
        wanted = null
        onError(err)
      }
    }
    busy = false
    onIdle()
    settled()
  }
  return {
    push: (day, glasses) => {
      wanted = { day, glasses }
      if (!busy) void drain()
    },
  }
}
