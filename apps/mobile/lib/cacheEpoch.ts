// When the offline cache must be emptied once, on the first launch of a new app. Kept apart
// from lib/offlineCache.ts so it can be tested without expo-file-system.

/** Raise when a cached response changes shape so the old one must never be read again.
 *  2: 2.8.0, where every page is `{ items, page, limit, hasNextPage, total }`. */
export const RESPONSE_EPOCH = 2;

/** The marker holding the epoch the cache was last cleared for. Lives in the cache directory
 *  and survives sign-out, so the clear runs once per install, not once per session. */
export const EPOCH_FILE = "epoch.json";

/** The offline queue shares the directory and is never cleared (see lib/outbox.ts). */
export const isOutboxFile = (name: string): boolean => name.startsWith("outbox.");

/** Files no cache clear may delete: the queue and the marker. */
export const isKeptFile = (name: string): boolean => isOutboxFile(name) || name === EPOCH_FILE;

/** What the marker records: the epoch, and the app build that last cleared the cache. */
export type Marker = { epoch: number; app: string | null };

/** "2.9.2 (31)": the app version and build the cache is kept for. */
export const appStamp = (version: string | null | undefined, build: string | null | undefined): string =>
  `${version ?? "?"} (${build ?? "?"})`;

/** About 40 response shapes share the cache, and a hand-raised epoch is easy to forget, so a
 *  new version or build clears it once too (gaps row 178). */
export const needsClear = (stored: Marker | null, app: string): boolean =>
  stored === null || stored.epoch < RESPONSE_EPOCH || stored.app !== app;

/** The marker's content, or null when it is missing or unreadable (both mean "clear"). A
 *  marker from 2.9.1 or older has no `app`. */
export const parseEpoch = (raw: string | null): Marker | null => {
  if (raw === null) return null;
  try {
    const { epoch, app } = JSON.parse(raw) as { epoch?: unknown; app?: unknown };
    return typeof epoch === "number" ? { epoch, app: typeof app === "string" ? app : null } : null;
  }
  catch {
    return null;
  }
};

/**
 * Which cache files the one-time clear deletes: every cached response except those in `keep`.
 * `keep` is the signed-in user (`/auth/me`), which is how an offline first launch stays signed
 * in; its shape did not change.
 */
export const filesToClear = (names: string[], keep: string[]): string[] =>
  names.filter((name) => !isKeptFile(name) && !keep.includes(name));
