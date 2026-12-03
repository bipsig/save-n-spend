import type { ITransaction } from "@save-n-spend/types";
import type { OutboxItem } from "@/lib/outbox";

// The queued transactions a list shows beside the server's rows, the same way on Home and
// Activity (gaps row 94). Pure, so it's tested under node (lib/pendingRows.test.ts).

/** A queued transaction as a row, and how it stands: waiting to sync, or failed. */
export type PendingRow = { tx: ITransaction; failed: boolean; error: string | null };

/**
 * The outbox items not yet in `serverRows`, newest queued last as the outbox holds them. An
 * item whose server twin is listed (same `clientId`) is dropped, so a sync whose response was
 * lost doesn't list the transaction twice.
 */
export const pendingRows = (items: OutboxItem[], serverRows: { clientId?: string | null }[]): PendingRow[] => {
  const synced = new Set(serverRows.map((tx) => tx.clientId).filter((cid): cid is string => !!cid));
  return items
    .filter((item) => !synced.has(item.clientId))
    .map((item) => ({
      tx: { ...item.payload, _id: item.clientId, clientId: item.clientId } as unknown as ITransaction,
      failed: item.status === "failed",
      error: item.error ?? null,
    }));
};
