// The phone's own record of its last 50 calls to snw-api, for Diagnostics. Kept on the phone so
// it has the calls that never reached the server (offline, asleep), which are the ones worth
// seeing. Only what the server log keeps too: method, route pattern, result, time, Ref.
//
// A file, not SecureStore: fifty entries are well past its 2 KB comfort. Writes are batched,
// since every call adds an entry. Cleared on sign-out (store/session).
import * as FileSystem from 'expo-file-system/legacy'
import { create } from 'zustand'
import { PHONE_LOG_CALLS } from '@/lib/notice'

const FILE = `${FileSystem.documentDirectory}snw-request-log.json`
export const REQUEST_LOG_MAX = PHONE_LOG_CALLS
const WRITE_DELAY_MS = 1000

export type RequestLogEntry = {
  requestId: string
  method: string
  route: string
  /** 0 when nothing came back. */
  status: number
  durationMs: number
  /** ISO. */
  at: string
  /** The error's message on a failure. */
  message?: string
}

let writeTimer: ReturnType<typeof setTimeout> | null = null
const scheduleWrite = (entries: RequestLogEntry[]) => {
  if (writeTimer) clearTimeout(writeTimer)
  writeTimer = setTimeout(() => {
    writeTimer = null
    FileSystem.writeAsStringAsync(FILE, JSON.stringify(entries)).catch(() => {})
  }, WRITE_DELAY_MS)
}

interface RequestLogState {
  entries: RequestLogEntry[]
  hydrate: () => Promise<void>
  add: (entry: RequestLogEntry) => void
  clear: () => void
}

export const useRequestLog = create<RequestLogState>((set, get) => ({
  entries: [],
  hydrate: async () => {
    try {
      const saved = JSON.parse(await FileSystem.readAsStringAsync(FILE)) as RequestLogEntry[]
      // Calls made since launch come first.
      if (Array.isArray(saved)) set({ entries: [...get().entries, ...saved].slice(0, REQUEST_LOG_MAX) })
    }
    catch {
      // No file yet.
    }
  },
  add: (entry) => {
    const entries = [entry, ...get().entries].slice(0, REQUEST_LOG_MAX)
    set({ entries })
    scheduleWrite(entries)
  },
  clear: () => {
    set({ entries: [] })
    if (writeTimer) clearTimeout(writeTimer)
    writeTimer = null
    void FileSystem.deleteAsync(FILE, { idempotent: true }).catch(() => {})
  },
}))
