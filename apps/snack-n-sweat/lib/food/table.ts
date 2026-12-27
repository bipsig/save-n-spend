// The food table on the phone (design 5.6, plan-review 1.4): fetched from GET /foods with its
// ETag, kept in the documents folder, checked at most once a day. In M1 there is no bundled
// copy, so the first meal needs one fetch; after that it reads offline.
import * as FileSystem from 'expo-file-system/legacy'
import { create } from 'zustand'
import { request } from '@/lib/api/client'
import { indexFoods, type FoodIndex } from '@/lib/api/data/findFood'
import type { FoodTable } from '@/lib/api/contract'

const FILE = `${FileSystem.documentDirectory}snw-foods.json`
const DAY_MS = 24 * 60 * 60 * 1000

type Saved = { etag: string | null; checkedAt: number; table: FoodTable }

interface TableState {
  index: FoodIndex | null
  version: number | null
  loading: boolean
  error: string | null
  /** Reads the saved copy, then asks the server when it is a day old or missing. */
  load: () => Promise<FoodIndex | null>
}

let saved: Saved | null = null
let inFlight: Promise<FoodIndex | null> | null = null

const readSaved = async (): Promise<Saved | null> => {
  try {
    if (!(await FileSystem.getInfoAsync(FILE)).exists) return null
    return JSON.parse(await FileSystem.readAsStringAsync(FILE)) as Saved
  }
  catch {
    return null
  }
}

/** Whether the saved copy should be checked against the server now. */
export const needsCheck = (copy: Pick<Saved, 'checkedAt'> | null, now: number): boolean => !copy || now - copy.checkedAt >= DAY_MS

export const useFoodTable = create<TableState>((set, get) => ({
  index: null,
  version: null,
  loading: false,
  error: null,

  load: () => (inFlight ??= (async () => {
    try {
      saved ??= await readSaved()
      if (saved && !get().index) set({ index: indexFoods(saved.table), version: saved.table.version })
      if (!needsCheck(saved, Date.now())) return get().index
      set({ loading: true, error: null })
      // Behind sign-in (SNW-26): the client sends the token and refreshes it like any route.
      const reply = await request<FoodTable>('GET', '/foods', undefined, {
        cache: false,
        headers: saved?.etag ? { 'If-None-Match': saved.etag } : {},
      })
      if (reply.status === 304 && saved) saved = { ...saved, checkedAt: Date.now() }
      else saved = { etag: reply.headers?.get('ETag') ?? null, checkedAt: Date.now(), table: reply.data }
      void FileSystem.writeAsStringAsync(FILE, JSON.stringify(saved)).catch(() => {})
      set({ index: get().index && reply.status === 304 ? get().index : indexFoods(saved.table), version: saved.table.version, loading: false })
      return get().index
    }
    catch (err) {
      // Offline with a saved copy still reads meals; without one the entry screen says why.
      set({ loading: false, error: get().index ? null : (err as Error).message })
      return get().index
    }
    finally {
      inFlight = null
    }
  })()),
}))
