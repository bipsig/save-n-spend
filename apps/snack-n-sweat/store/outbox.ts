// The offline write queue's store (SNW-55, Save n Spend's store/outbox.ts): the signed-in
// account's waiting entries, the one drain at a time, and when it runs. Drains on sign-in and
// launch once the session is known, on coming back online or unpaused, on agreeing to a newer
// notice, on return to the foreground, and right after an entry is queued.
import { AppState } from 'react-native'
import { create } from 'zustand'
import { request } from '@/lib/api/client'
import { ApiError } from '@/lib/api/error'
import { clearDraft, entryFromDraft, readDraft } from '@/lib/food/draft'
import { holderFor, makeIdempotencyKey } from '@/lib/idempotency'
import { QUEUE_FULL, idOf, pathOf, readOutbox, withEntry, writeOutbox, type OutboxEntry, type OutboxItem } from '@/lib/outbox'
import { drainQueue } from '@/lib/outboxDrain'
import { shouldQueue } from '@/lib/outboxPolicy'
import { syncedLine } from '@/lib/pendingDay'
import { replanReminders } from '@/lib/reminderSchedule'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { toast } from '@/store/toast'

interface OutboxState {
  userId: string | null
  items: OutboxItem[]
  load: (userId: string) => Promise<void>
  /** Signed out: forget the entries in memory. The file stays for the next sign-in. */
  resetMemory: () => void
  /** Written to the file before it resolves; throws when it can't be (or the queue is full). */
  enqueue: (entry: OutboxEntry, idempotencyKey: string) => Promise<void>
  retry: (id: string) => void
  remove: (id: string) => void
  drain: () => Promise<void>
}

// Module level, as Save n Spend's: an automatic drain and a Try again tap never send twice.
let draining: Promise<void> | null = null
let attempt = 0
/** Set only when the server named a wait (Retry-After, paused); otherwise a trigger may drain at once. */
let notBefore = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
/** Bumped on every account change, so a drain or load for the account that left is dropped. */
let epoch = 0

const clearRetry = () => {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
}

export const useOutbox = create<OutboxState>((set, get) => {
  const save = async () => {
    const { userId, items } = get()
    if (userId) await writeOutbox(userId, items)
  }

  const drain = (): Promise<void> => {
    if (draining) return draining
    if (Date.now() < notBefore || !get().userId || !useSession.getState().tokens) return Promise.resolve()
    if (!get().items.some((i) => i.status === 'queued')) return Promise.resolve()
    const started = epoch
    draining = (async () => {
      clearRetry()
      try {
        const result = await drainQueue({
          items: () => (started === epoch ? get().items : []),
          update: (fn) => { if (started === epoch) set((s) => ({ items: fn(s.items) })) },
          save,
          send: (item) => {
            const { method, path } = pathOf(item)
            return request(method, path, item.body, { idempotencyKey: item.idempotencyKey })
          },
          attempt,
        })
        if (started !== epoch) return
        attempt = result.attempt
        if (result.retry) {
          const { delayMs, wait } = result.retry
          notBefore = wait ? Date.now() + delayMs : 0
          retryTimer = setTimeout(() => {
            retryTimer = null
            notBefore = 0
            void drain()
          }, delayMs)
        }
        if (result.synced.length > 0) {
          toast.success(syncedLine(result.synced.length))
          if (result.synced.some((i) => i.kind === 'meal' || i.kind === 'weight')) void replanReminders()
        }
      }
      catch {
        // A file that can't be written: the entries stay in memory and go on the next trigger.
      }
    })().finally(() => {
      draining = null
    })
    return draining
  }

  return {
    userId: null,
    items: [],

    load: async (userId) => {
      const started = epoch
      let items = await readOutbox(userId)
      // The meal that waited as a draft before the queue (design 5.5) goes in once, then the
      // draft file goes. shortcut: the draft file was never per account, so whoever signs in
      // first after the update gets it; an old draft is rare and was saved that way before too.
      const draft = entryFromDraft(await readDraft())
      if (started !== epoch) return
      if (draft) {
        items = withEntry(items, draft, draft.body.clientId, Date.now()) ?? items
        await writeOutbox(userId, items).catch(() => {})
        await clearDraft()
      }
      set({ userId, items })
    },

    resetMemory: () => {
      epoch++
      clearRetry()
      attempt = 0
      notBefore = 0
      set({ userId: null, items: [] })
    },

    enqueue: async (entry, idempotencyKey) => {
      const { userId, items } = get()
      if (!userId) throw new Error("You're signed out. Sign in and try again.")
      const next = withEntry(items, entry, idempotencyKey, Date.now())
      if (!next) throw new Error(QUEUE_FULL)
      // Awaited: "saved on this phone" must never come before the file holds it.
      await writeOutbox(userId, next)
      set({ items: next })
    },

    retry: (id) => {
      set((s) => ({
        items: s.items.map((i) => (i.id === id
          ? {
              ...i,
              status: 'queued' as const,
              error: undefined,
              errorCode: undefined,
              // The server saw this key with another body, so it can never succeed under it.
              ...(i.errorCode === 'idempotency_mismatch' ? { idempotencyKey: makeIdempotencyKey() } : {}),
            }
          : i)),
      }))
      void save().catch(() => {})
      // A tap is a fresh start: no backoff from earlier passes.
      attempt = 0
      notBefore = 0
      void drain()
    },

    remove: (id) => {
      set((s) => ({ items: s.items.filter((i) => i.id !== id) }))
      void save().catch(() => {})
    },

    drain,
  }
})

/** How many entries this phone holds for the account, waiting or failed. */
export const unsyncedCount = (): number => useOutbox.getState().items.length

/**
 * Sends an add (or a day's weight or water) now, or keeps it in the queue when the server can't
 * be reached. `scope` names the intent for its Idempotency-Key, as `sendKeyed` does. With an entry
 * for the same day or clientId already waiting, it joins the queue behind the others, so an older
 * value can't land after it.
 */
export const writeOrQueue = async (scope: string, entry: OutboxEntry): Promise<'sent' | 'queued'> => {
  const { method, path } = pathOf(entry)
  const holder = holderFor(scope)
  const idempotencyKey = holder.keyFor(method, path, entry.body)
  const store = useOutbox.getState()
  const queue = async () => {
    await store.enqueue(entry, idempotencyKey)
    holder.reset()
    void useOutbox.getState().drain()
    return 'queued' as const
  }
  if (store.items.some((i) => i.id === idOf(entry))) return queue()
  try {
    await request(method, path, entry.body, { idempotencyKey })
  }
  catch (err) {
    if (shouldQueue(err)) return queue()
    // The clientId already reached the server: what the user asked for is saved.
    if (!(err instanceof ApiError && err.code === 'duplicate')) throw err
  }
  holder.reset()
  return 'sent'
}

/** What a screen says once an entry waits on the phone. */
export const QUEUED_MESSAGE = "Saved on this phone. It'll sync when you're back online."

// Who is signed in decides whose file is loaded; signing out keeps the file and forgets the rest.
useSession.subscribe((state, prev) => {
  const id = state.status === 'authed' ? state.user?._id ?? null : null
  const before = prev.status === 'authed' ? prev.user?._id ?? null : null
  if (id === before) {
    if (!prev.consentCurrent && state.consentCurrent) void useOutbox.getState().drain()
    return
  }
  useOutbox.getState().resetMemory()
  if (id) void useOutbox.getState().load(id).then(() => useOutbox.getState().drain())
})

useConnectivity.subscribe((state, prev) => {
  if ((prev.offline && !state.offline) || (prev.paused && !state.paused)) {
    notBefore = 0
    void useOutbox.getState().drain()
  }
})

AppState.addEventListener('change', (next) => {
  if (next === 'active') void useOutbox.getState().drain()
})
