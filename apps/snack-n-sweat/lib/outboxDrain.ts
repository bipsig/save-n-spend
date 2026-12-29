// One pass over the offline queue, oldest first, with persistence and sending passed in so the
// rules are tested under node (Save n Spend's lib/outboxDrain.ts). store/outbox.ts runs it.
import { withoutSent, type OutboxItem } from './outbox'
import { decide } from './outboxPolicy'

export type DrainDeps = {
  items: () => OutboxItem[]
  update: (fn: (items: OutboxItem[]) => OutboxItem[]) => void
  /** Writes the current items to the file. */
  save: () => Promise<void>
  send: (item: OutboxItem) => Promise<unknown>
  /** Retries in a row before this pass, for the backoff. */
  attempt: number
}

export type DrainResult = {
  /** What landed this pass, by kind. */
  synced: OutboxItem[]
  retry: { delayMs: number; wait: boolean } | null
  /** True when the pass stopped for a sign-in or the notice. */
  stopped: boolean
  /** Retries in a row after this pass. */
  attempt: number
}

export const drainQueue = async (deps: DrainDeps): Promise<DrainResult> => {
  const synced: OutboxItem[] = []
  let attempt = deps.attempt
  const done = async (item: OutboxItem) => {
    deps.update((items) => withoutSent(items, item))
    await deps.save()
    synced.push(item)
    attempt = 0
  }

  // Read again each time round, so an entry added or retried during the pass goes in this one.
  for (;;) {
    const item = deps.items().find((i) => i.status === 'queued')
    if (!item) break
    try {
      await deps.send(item)
      await done(item)
      continue
    }
    catch (err) {
      const decision = decide(err, attempt + 1)
      if (decision.kind === 'synced') {
        await done(item)
        continue
      }
      if (decision.kind === 'stop') return { synced, retry: null, stopped: true, attempt }
      // Unreachable or busy: the rest of the queue would fare the same.
      if (decision.kind === 'retry') return { synced, retry: { delayMs: decision.delayMs, wait: decision.wait }, stopped: false, attempt: attempt + 1 }
      // Shown on Today, never dropped, and it doesn't hold up the rest.
      deps.update((items) => items.map((i) => (
        i.id === item.id && i.idempotencyKey === item.idempotencyKey ? { ...i, status: 'failed' as const, error: decision.message, errorCode: decision.code } : i
      )))
      await deps.save()
      attempt = 0
    }
  }
  return { synced, retry: null, stopped: false, attempt }
}
