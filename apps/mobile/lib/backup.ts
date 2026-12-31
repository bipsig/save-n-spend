import * as DocumentPicker from "expo-document-picker";
// SDK 54 ships a new file API by default; the classic string helpers we need
// (writeAsStringAsync / readAsStringAsync / cacheDirectory) live under /legacy.
import * as FileSystem from "expo-file-system/legacy";
import { BACKUP_COLLECTIONS, type BackupCollection, type IUser } from "@save-n-spend/types";
import { ApiError, get, post } from "@/lib/api";
import { UPLOAD_TIMEOUT_MS } from "@/lib/reach";
import { dayStamp, shareFile } from "@/lib/export";
import { exportFileName } from "@/lib/exportFileName";

// What a picked file holds of each collection, for the confirm sheet's copy. One left out of
// an older file counts 0.
export type BackupCounts = Record<BackupCollection, number>;

export type BackupPayload = Record<string, unknown>;

export type PickedBackup = {
  payload: BackupPayload;
  exportedAt: string;
  counts: BackupCounts;
};

// The server counts only what it replaced: a collection an older file left out and that
// restore keeps is not in `counts`.
export type RestoreResult = { counts: Partial<BackupCounts>; user: IUser };

// Fetch the account's full backup and hand it to the OS share sheet as a JSON file —
// the same write-then-share mechanism `lib/export.ts` uses for CSV/PDF. Never from the saved
// copy (gaps row 8): a file named for today holding Monday's data, restored later, would wipe
// everything since. No answer, or a waking server, fails instead.
export const exportBackup = async (): Promise<void> => {
  const backup = await get<BackupPayload>("/backup", { cache: false });
  const today = dayStamp(new Date());
  const uri = `${FileSystem.cacheDirectory}${exportFileName("backup", today, today, today)}.json`;
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(backup), {
    encoding: FileSystem.EncodingType.UTF8,
  });

  await shareFile(uri, "application/json", "public.json", "Backup");
};

// Reads and shape-checks the picked file, but restores nothing yet — the caller shows
// a confirm sheet with `counts`/`exportedAt` first, so a bad file never gets as far as
// "are you sure". Returns null on cancel.
export const pickBackupFile = async (): Promise<PickedBackup | null> => {
  const result = await DocumentPicker.getDocumentAsync({ type: "application/json" });
  if (result.canceled) return null;

  const raw = await FileSystem.readAsStringAsync(result.assets[0].uri);
  let payload: BackupPayload;
  try {
    payload = JSON.parse(raw) as BackupPayload;
  }
  catch {
    throw new Error("That file isn't valid JSON.");
  }

  if (payload.version !== 1 || typeof payload.exportedAt !== "string") {
    throw new Error("That doesn't look like a Save n Spend backup file.");
  }

  const counts = Object.fromEntries(
    BACKUP_COLLECTIONS.map((key) => [key, Array.isArray(payload[key]) ? (payload[key] as unknown[]).length : 0])
  ) as BackupCounts;

  return { payload, exportedAt: payload.exportedAt, counts };
};

// No multipart/FormData needed — a backup already IS JSON, so the picked file's parsed
// contents go straight through the app's normal JSON request helper. `confirm: true` is
// the server-side half of the destructive-action guard.
export const restoreBackup = (payload: BackupPayload): Promise<RestoreResult> =>
  post<RestoreResult>("/backup/restore", { ...payload, confirm: true }, { timeoutMs: UPLOAD_TIMEOUT_MS });

/** What Settings says when a restore got no answer: the server may have committed it anyway. */
export const RESTORE_UNKNOWN_MESSAGE =
  "No answer from the server, so the restore may have gone through. Check your accounts before restoring again";

/**
 * Restores, then `reload`s the session with the restored user. With no answer at all the server
 * may still have committed it, so the session is reloaded anyway (with no user) and the outcome
 * is "unknown" rather than a failure. A refusal still rejects, and nothing is reloaded.
 */
export const restoreAndReload = async (
  payload: BackupPayload,
  reload: (user: IUser | null) => Promise<void>,
): Promise<"restored" | "unknown"> => {
  let result: RestoreResult;
  try {
    result = await restoreBackup(payload);
  }
  catch (err) {
    if (!(err instanceof ApiError && err.status === 0)) throw err;
    await reload(null);
    return "unknown";
  }
  await reload(result.user);
  return "restored";
};
