// The offline write queue (SNW-55, Save n Spend's lib/outbox.ts): adds made with no answer from
// the server, kept on the phone and sent once it answers again. One file per account, outside
// the read cache's folder, so a sign-out (chosen or forced) keeps it for the next sign-in.
// Pure apart from the file helpers at the bottom; the rules are tested under node.
import * as FileSystem from 'expo-file-system/legacy'
import type { MealBody, WaterBody, WeightBody, WorkoutBody } from '@snack-n-sweat/types'
import { MAX_ITEMS } from './outboxPolicy'

/** Each kind is idempotent on the server (m3-design 10): meals and workouts by clientId, weight
 *  and water by day. Edits and deletes never queue. */
export type OutboxEntry =
  | { kind: 'meal'; body: MealBody }
  | { kind: 'workout'; body: WorkoutBody }
  | { kind: 'weight'; day: string; body: WeightBody }
  | { kind: 'water'; day: string; body: WaterBody }

// Fields are only ever added, so a file written by one version loads in the next.
export type OutboxItem = OutboxEntry & {
  /** `meal:<clientId>`, `workout:<clientId>`, `weight:<day>`, `water:<day>`: a later entry with
   *  the same id replaces a waiting one (a second weight that day, another water tap). */
  id: string
  /** Sent on every try of this body. A replaced body gets a new one. */
  idempotencyKey: string
  createdAt: number
  status: 'queued' | 'failed'
  error?: string
  errorCode?: string | null
}

export { MAX_ITEMS }

export const QUEUE_FULL = `${MAX_ITEMS} entries are waiting to sync. Connect so they can go first.`

export const idOf = (entry: OutboxEntry): string =>
  entry.kind === 'meal' || entry.kind === 'workout' ? `${entry.kind}:${entry.body.clientId}` : `${entry.kind}:${entry.day}`

export const pathOf = (entry: OutboxEntry): { method: 'POST' | 'PUT'; path: string } => {
  switch (entry.kind) {
    case 'meal': return { method: 'POST', path: '/meals' }
    case 'workout': return { method: 'POST', path: '/workouts' }
    case 'weight': return { method: 'PUT', path: `/weights/${entry.day}` }
    case 'water': return { method: 'PUT', path: `/water/${entry.day}` }
  }
}

/** The queue with `entry` added at the back, or in place of a waiting one with the same id (kept
 *  where it was, so the order of days doesn't change). Null when the queue is full. */
export const withEntry = (items: OutboxItem[], entry: OutboxEntry, idempotencyKey: string, now: number): OutboxItem[] | null => {
  const item = { ...entry, id: idOf(entry), idempotencyKey, createdAt: now, status: 'queued' } as OutboxItem
  if (items.some((i) => i.id === item.id)) return items.map((i) => (i.id === item.id ? item : i))
  if (items.length >= MAX_ITEMS) return null
  return [...items, item]
}

/** Gone once sent, but only if it is still the body that was sent: a water tap that replaced it
 *  while it was in flight stays to go next. */
export const withoutSent = (items: OutboxItem[], sent: Pick<OutboxItem, 'id' | 'idempotencyKey'>): OutboxItem[] =>
  items.filter((i) => !(i.id === sent.id && i.idempotencyKey === sent.idempotencyKey))

/** A synced meal, weight or water changes what today's reminders skip, so the week is planned
 *  again; a workout never does. */
export const syncReplansReminders = (synced: Pick<OutboxEntry, 'kind'>[]): boolean =>
  synced.some((i) => i.kind === 'meal' || i.kind === 'weight' || i.kind === 'water')

const DIR = `${FileSystem.documentDirectory}snw-outbox/`
const fileFor = (userId: string): string => `${DIR}snw-outbox.${userId}.json`

export const readOutbox = async (userId: string): Promise<OutboxItem[]> => {
  try {
    const file = fileFor(userId)
    if (!(await FileSystem.getInfoAsync(file)).exists) return []
    const items = JSON.parse(await FileSystem.readAsStringAsync(file)) as unknown
    return Array.isArray(items) ? (items as OutboxItem[]) : []
  }
  catch {
    return []
  }
}

/** Throws when the file can't be written: the caller must not say "saved on this phone" then. */
export const writeOutbox = async (userId: string, items: OutboxItem[]): Promise<void> => {
  if (!(await FileSystem.getInfoAsync(DIR)).exists) await FileSystem.makeDirectoryAsync(DIR, { intermediates: true })
  await FileSystem.writeAsStringAsync(fileFor(userId), JSON.stringify(items))
}
