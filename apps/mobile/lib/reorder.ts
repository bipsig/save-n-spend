import { patch } from "@/lib/api";

export { applyOrder, categorySetOrder, wholeOrder } from "@/lib/reorderSet";

let queue: Promise<unknown> = Promise.resolve();

/**
 * PATCHes an order, one request at a time app-wide.
 *
 * Reordering is a burst of taps and each request carries the whole set as absolute positions,
 * so with two in flight a stale one can land last and overwrite the order the user actually
 * left. Chained rather than per-endpoint because these are a handful of tiny writes and one
 * chain saves categories and accounts each keeping their own copy of this reasoning.
 */
export const persistOrder = async (path: string, ids: string[]): Promise<void> => {
  // A failed write must not break the chain for the next one.
  const write = queue.catch(() => {}).then(() => patch<{ reordered: number }>(path, { ids }));
  queue = write.catch(() => {});
  await write;
};
