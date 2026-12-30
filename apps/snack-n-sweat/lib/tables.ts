// The tables the phone keeps (design 5.6, 11.2, plan-review 1.4): the food table from GET
// /foods, the activity table from GET /activities and the exercise list from GET /exercises. Each is fetched with its ETag, kept
// in the documents folder, and checked at most once a day. Both routes are behind sign-in, so
// they go through the API client like any protected route. No bundled copy in M1: the first
// use needs one fetch, and after that they work offline.
import * as FileSystem from 'expo-file-system/legacy'
import { create, type StoreApi, type UseBoundStore } from 'zustand'
import { request } from '@/lib/api/client'
import { indexFoods, type FoodIndex } from '@/lib/api/data/findFood'
import type { ActivityTable, ExerciseTable, FoodTable } from '@snack-n-sweat/types'

const DAY_MS = 24 * 60 * 60 * 1000

type Saved<T> = { etag: string | null; checkedAt: number; table: T }

export interface TableState<V> {
  /** The table, ready to read (the food table indexed for search). */
  value: V | null
  loading: boolean
  error: string | null
  /** Reads the saved copy, then asks the server when it is a day old or missing. */
  load: () => Promise<V | null>
}

/** Whether a saved copy should be checked against the server now: missing, a day old, or older
 *  than the table this app reads (a v1 food table has no nutrients, SNW-67 design 3.4). */
export const needsCheck = (copy: { checkedAt: number; table: unknown } | null, now: number, minVersion = 0): boolean =>
  !copy || now - copy.checkedAt >= DAY_MS || ((copy.table as { version?: number } | null)?.version ?? 0) < minVersion

/** The first food table with nutrients. */
export const FOODS_MIN_VERSION = 2
/** The first activity table with the bodyweight Gym rows (SNW-120 6.2). */
export const ACTIVITIES_MIN_VERSION = 2

const createTable = <T, V>(path: string, fileName: string, prepare: (table: T) => V, minVersion = 0): UseBoundStore<StoreApi<TableState<V>>> => {
  const file = `${FileSystem.documentDirectory}${fileName}`
  let saved: Saved<T> | null = null
  let inFlight: Promise<V | null> | null = null

  const readSaved = async (): Promise<Saved<T> | null> => {
    try {
      if (!(await FileSystem.getInfoAsync(file)).exists) return null
      return JSON.parse(await FileSystem.readAsStringAsync(file)) as Saved<T>
    }
    catch {
      return null
    }
  }

  return create<TableState<V>>((set, get) => ({
    value: null,
    loading: false,
    error: null,
    load: () => (inFlight ??= (async () => {
      try {
        saved ??= await readSaved()
        if (saved && !get().value) set({ value: prepare(saved.table) })
        if (!needsCheck(saved, Date.now(), minVersion)) return get().value
        set({ loading: true, error: null })
        const reply = await request<T>('GET', path, undefined, { cache: false, headers: saved?.etag ? { 'If-None-Match': saved.etag } : {} })
        const unchanged = reply.status === 304 && saved
        saved = unchanged && saved ? { ...saved, checkedAt: Date.now() } : { etag: reply.headers?.get('ETag') ?? null, checkedAt: Date.now(), table: reply.data }
        void FileSystem.writeAsStringAsync(file, JSON.stringify(saved)).catch(() => {})
        set({ value: unchanged && get().value ? get().value : prepare(saved.table), loading: false })
        return get().value
      }
      catch (err) {
        // Offline with a saved copy still works; without one the screen says why.
        set({ loading: false, error: get().value ? null : (err as Error).message })
        return get().value
      }
      finally {
        inFlight = null
      }
    })()),
  }))
}

export const useFoodTable = createTable<FoodTable, FoodIndex>('/foods', 'snw-foods.json', indexFoods, FOODS_MIN_VERSION)
export const useActivityTable = createTable<ActivityTable, ActivityTable>('/activities', 'snw-activities.json', (t) => t, ACTIVITIES_MIN_VERSION)
export const useExerciseTable = createTable<ExerciseTable, ExerciseTable>('/exercises', 'snw-exercises.json', (t) => t)

/** The tables, when Today opens (online, at most once a day each). */
export const loadTables = (): void => {
  void useFoodTable.getState().load()
  void useActivityTable.getState().load()
  void useExerciseTable.getState().load()
}
