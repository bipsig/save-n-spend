// What the offline queue does with each answer, by the error's `code` (Save n Spend's
// lib/outboxPolicy.ts, with Snack n Sweat's own codes). Pure, so it's tested under node.
import type { ApiErrorCode } from '@snack-n-sweat/types'
import { ApiError, isWaking } from './api/error'

export type OutboxDecision =
  | { kind: 'synced' }
  /** Leave it queued and try the queue again after `delayMs`. `wait` is set when the server
   *  named the wait (Retry-After, or paused), so nothing may send sooner. */
  | { kind: 'retry'; delayMs: number; wait: boolean }
  /** Signed out, a closed account or a newer notice: leave the queue exactly as it is until
   *  the person signs in or agrees. */
  | { kind: 'stop' }
  /** The server refused this one entry; it waits for Try again or Remove. */
  | { kind: 'failed'; message: string; code: ApiErrorCode | 'offline' }

const RETRY: ReadonlySet<string> = new Set<ApiErrorCode>(['rate_limited', 'idempotency_in_progress', 'internal'])

/** Most entries one phone keeps waiting for an account. */
export const MAX_ITEMS = 50

const MAX_BACKOFF_MS = 5 * 60_000
/** The server said it is paused: it won't be back in seconds, so don't ask before this. */
export const PAUSED_FLOOR_MS = 5 * 60_000

/** 2 s, 4 s, 8 s … up to five minutes. `attempt` counts from 1. */
export const backoffMs = (attempt: number): number => Math.min(MAX_BACKOFF_MS, 2_000 * 2 ** Math.max(0, attempt - 1))

export const decide = (err: unknown, attempt: number): OutboxDecision => {
  // Not a request failure (a bug): stop rather than mark a good entry failed.
  if (!(err instanceof ApiError)) return { kind: 'stop' }
  if (err.status === 401 || err.code === 'consent_update_required') return { kind: 'stop' }
  const named = err.retryAfterS === null ? 0 : err.retryAfterS * 1000
  if (err.paused) return { kind: 'retry', delayMs: Math.max(PAUSED_FLOOR_MS, named), wait: true }
  // No answer, or Render's page while the instance boots: the API never said no.
  if (err.status === 0 || isWaking(err) || RETRY.has(err.code) || err.status >= 500) {
    return { kind: 'retry', delayMs: Math.max(backoffMs(attempt), named), wait: named > 0 }
  }
  // The clientId is already on the account: an earlier try landed and its answer was lost.
  if (err.code === 'duplicate') return { kind: 'synced' }
  return { kind: 'failed', message: err.message, code: err.code }
}

/** Should a save that just failed wait in the queue rather than show its error? Only when the
 *  server couldn't be reached or isn't taking entries: no answer, paused, or still waking. A
 *  refusal, a busy limiter or a server error still shows on the screen, as before. */
export const shouldQueue = (err: unknown): boolean =>
  err instanceof ApiError && (err.status === 0 || err.paused || isWaking(err))
