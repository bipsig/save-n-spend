// Restore from a file (SNW-56, Save n Spend's lib/backup.ts pick-then-confirm): pick a JSON export
// in Files, check it here, and only after the confirm sheet post it to POST /restore, which adds
// what the account lacks (ruling Q11). The file goes from Files to snw-api and nowhere else.
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { post } from '@/lib/api/client'
import type { RestoreReply } from '@/lib/api/contract'
import { makeIdempotencyKey } from '@/lib/idempotency'
import { queryClient } from '@/lib/query/useApiQuery'
import { RESTORE_REFUSALS, checkRestoreText, type CheckedFile } from './restoreFile'

export type PickedFile = Extract<CheckedFile, { ok: true }> & {
  name: string
  /** One per pick, so a retry after a lost answer is the same restore; a new pick is a new one. */
  idempotencyKey: string
}

/** Null when the picker is cancelled; `{ ok: false }` with the line to show when the file can't be restored. */
export const pickRestoreFile = async (): Promise<PickedFile | Extract<CheckedFile, { ok: false }> | null> => {
  const result = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json'], copyToCacheDirectory: true })
  if (result.canceled || !result.assets[0]) return null
  const asset = result.assets[0]
  if (typeof asset.size === 'number' && asset.size > 10 * 1024 * 1024) return { ok: false, message: RESTORE_REFUSALS.tooBig }
  const text = await FileSystem.readAsStringAsync(asset.uri)
  // The copy in the cache folder is ours; Files keeps the original.
  void FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => {})
  const checked = checkRestoreText(text, asset.size ?? text.length)
  return checked.ok ? { ...checked, name: asset.name, idempotencyKey: makeIdempotencyKey() } : checked
}

/** Never from the cache and never queued: a restore needs the server's answer. Every screen reads again after it. */
export const restoreFile = async (picked: PickedFile): Promise<RestoreReply> => {
  const reply = await post<RestoreReply>('/restore', picked.file, { idempotencyKey: picked.idempotencyKey })
  void queryClient.invalidateQueries()
  return reply
}
