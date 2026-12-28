// "Delete, but give them 5 seconds" (Save n Spend's store/pendingDeletes.ts pattern, its own
// code). A delete hides its row at once and shows an Undo toast; the DELETE is sent when the
// window ends. Undo cancels it and the call is never made. A refused delete brings the row
// back and says so. The timers live at module level, so leaving the screen can't cancel one.
//
// shortcut: Save n Spend also writes each pending delete to disk and replays it on the next
// launch, so a delete inside the window survives the app being killed. Here a kill inside
// those 5 seconds keeps the entry; add the disk copy if that is ever reported.
import { create } from 'zustand'
import { makeIdempotencyKey } from '@/lib/idempotency'
import { toast } from '@/store/toast'

export const GRACE_MS = 5_000

/** Receives the delete's Idempotency-Key, to pass on to the API call. */
type Commit = (idempotencyKey: string) => Promise<void>

type Entry = { label: string; timer: ReturnType<typeof setTimeout>; commit: Commit; idempotencyKey: string }

interface PendingDeletesState {
  /** Reactive: every screen hides the entries whose key is here. */
  keys: Set<string>
  schedule: (key: string, label: string, commit: Commit, ms?: number) => void
  cancel: (key: string) => void
  /** Before signing out: a delete the user saw go must not come back because the session ended. */
  flushAll: () => Promise<void>
}

const entries = new Map<string, Entry>()

export const usePendingDeletes = create<PendingDeletesState>((set) => {
  const settle = (key: string) => {
    entries.delete(key)
    set((s) => {
      if (!s.keys.has(key)) return s
      const keys = new Set(s.keys)
      keys.delete(key)
      return { keys }
    })
  }

  return {
    keys: new Set(),

    schedule: (key, label, commit, ms = GRACE_MS) => {
      const existing = entries.get(key)
      if (existing) clearTimeout(existing.timer)
      const idempotencyKey = existing?.idempotencyKey ?? makeIdempotencyKey()
      const timer = setTimeout(() => {
        void commit(idempotencyKey)
          .catch((err) => toast.fromError(err, `Couldn't delete ${label}. It's back`))
          .finally(() => settle(key))
      }, ms)
      entries.set(key, { label, timer, commit, idempotencyKey })
      set((s) => ({ keys: new Set(s.keys).add(key) }))
    },

    cancel: (key) => {
      const existing = entries.get(key)
      if (!existing) return
      clearTimeout(existing.timer)
      settle(key)
    },

    flushAll: async () => {
      const pending = [...entries.values()]
      for (const e of pending) clearTimeout(e.timer)
      entries.clear()
      set({ keys: new Set() })
      await Promise.allSettled(pending.map((e) => e.commit(e.idempotencyKey)))
    },
  }
})

/** Hide now, Undo for 5 seconds, then send. `what` names it in the toast: "Lunch deleted". */
export const deleteWithUndo = (key: string, what: string, commit: Commit): void => {
  usePendingDeletes.getState().schedule(key, what.toLowerCase(), commit)
  toast.action('info', `${what} deleted`, { label: 'Undo', onPress: () => usePendingDeletes.getState().cancel(key) })
}
