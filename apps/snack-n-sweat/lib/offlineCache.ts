// The last answer to every GET, per user, so a screen shows its saved copy when the server
// can't be reached. In the documents folder, not caches: iOS may purge caches under pressure.
// Every method swallows its own errors: the cache must never fail the request it helps.
import * as FileSystem from 'expo-file-system/legacy'

const DIR = `${FileSystem.documentDirectory}snw-offline/`

/** Bumped when a cached reply's shape changes; an older entry reads as a miss. */
const VERSION = 1

type Entry<T> = { v: number; path: string; owner: string; fetchedAt: number; data: T }

/** FNV-1a: a path's query string can't be a file name, and the entry keeps the real path and
 *  owner, so a collision is caught on read. */
export const keyFor = (text: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

const fileFor = (path: string, owner: string): string => `${DIR}${keyFor(`${owner} ${path}`)}.json`

export const read = async <T>(path: string, owner: string | null): Promise<{ data: T; fetchedAt: number } | null> => {
  if (!owner) return null
  try {
    const file = fileFor(path, owner)
    if (!(await FileSystem.getInfoAsync(file)).exists) return null
    const entry = JSON.parse(await FileSystem.readAsStringAsync(file)) as Entry<T>
    return entry.v === VERSION && entry.path === path && entry.owner === owner ? { data: entry.data, fetchedAt: entry.fetchedAt } : null
  }
  catch {
    return null
  }
}

export const write = async <T>(path: string, data: T, owner: string | null): Promise<void> => {
  if (!owner) return
  try {
    if (!(await FileSystem.getInfoAsync(DIR)).exists) await FileSystem.makeDirectoryAsync(DIR, { intermediates: true })
    const entry: Entry<T> = { v: VERSION, path, owner, fetchedAt: Date.now(), data }
    await FileSystem.writeAsStringAsync(fileFor(path, owner), JSON.stringify(entry))
  }
  catch {
    // A missed save only means no saved copy next time.
  }
}

export const clearAll = async (): Promise<void> => {
  try {
    await FileSystem.deleteAsync(DIR, { idempotent: true })
  }
  catch {
    // Entries are keyed by user, so a leftover is never shown to the next account.
  }
}
