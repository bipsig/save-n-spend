// The offline write queue's persistence — one JSON file per signed-in user, in the same
// directory the read cache uses (see lib/offlineCache.ts), but never touched by that
// cache's own clearAll(): a queued transaction must survive a sign-out the user didn't
// choose (a 401 while offline-authed on stale data — see app/_layout.tsx's boot flow)
// just as much as one they did.
import * as FileSystem from "expo-file-system/legacy";
import type { ApiErrorCode } from "@save-n-spend/types";

const DIR = `${FileSystem.documentDirectory}offline-cache/`;

// Fields are only ever added: a file written by 2.6.0 has to load, and one written by this
// app has to load in 2.6.0 if it is reinstalled.
export type OutboxItem = {
  clientId: string;
  payload: Record<string, unknown>;
  createdAt: number;
  status: "queued" | "failed";
  error?: string;
  /** Sent as the Idempotency-Key on every try. Absent on items 2.6.0 queued until their
   *  first send gives them one. */
  idempotencyKey?: string;
  errorCode?: ApiErrorCode | null;
  /** The shape the item was written in (gaps row 178). Absent on items queued before 2.9.2:
   *  version 0, the same fields as 1. */
  v?: number;
};

/** Raise it, with a step in `migrate`, if a field is ever renamed or changes meaning; an added
 *  field needs neither. The file stays a bare array so an older app can still read it. */
export const OUTBOX_VERSION = 1;

/** An item read from disk, in the shape this app sends. No version has needed a step yet. */
export const migrate = (item: OutboxItem): OutboxItem => item;

const fileFor = (userId: string): string => `${DIR}outbox.${userId}.json`;

const ensureDir = async (): Promise<void> => {
  try {
    const info = await FileSystem.getInfoAsync(DIR);
    if (!info.exists) await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
  }
  catch {
    // Handled by the caller's own write failing — nothing to do here.
  }
};

export const readOutbox = async (userId: string): Promise<OutboxItem[]> => {
  try {
    const file = fileFor(userId);
    const info = await FileSystem.getInfoAsync(file);
    if (!info.exists) return [];
    const raw = await FileSystem.readAsStringAsync(file, { encoding: FileSystem.EncodingType.UTF8 });
    const items = JSON.parse(raw) as unknown;
    return Array.isArray(items) ? (items as OutboxItem[]).map(migrate) : [];
  }
  catch {
    return [];
  }
};

export const writeOutbox = async (userId: string, items: OutboxItem[]): Promise<void> => {
  try {
    await ensureDir();
    const stamped = items.map((item) => (item.v === undefined ? { ...item, v: OUTBOX_VERSION } : item));
    await FileSystem.writeAsStringAsync(fileFor(userId), JSON.stringify(stamped), { encoding: FileSystem.EncodingType.UTF8 });
  }
  catch {
    // A failed write here is the one failure this whole feature exists to prevent, but
    // there's nowhere to surface it from a background persistence call — the caller
    // (store/outbox.ts) keeps its in-memory copy as the source of truth until the next
    // successful write.
  }
};
