import type { CoverPayload, ITransaction } from "@save-n-spend/types";
import { del, get, patch, post, type RequestOptions } from "@/lib/api";
import { useApiQuery } from "@/lib/query/useApiQuery";
import { useAccountStore } from "@/store/accounts";

// The Warranties & returns requests (2.9.0). The rules and the words are lib/cover.ts.

export const useCover = () => useApiQuery<CoverPayload>("/cover");

export const fetchTransaction = (id: string) => get<ITransaction>(`/transactions/${id}`);

export type CoverDatesBody = { returnBy?: string | null; warrantyUntil?: string | null };

export const setCoverDates = (id: string, body: CoverDatesBody, opts?: RequestOptions) =>
  patch<ITransaction | null>(`/transactions/${id}`, body, opts);

export type ReturnBody = { returnedOn: string; refund?: { amount: number; account: string } };

/** Marks the purchase returned and logs the refund in one write; the account store reloads,
 *  since the refund moved a balance. */
export const markReturned = async (id: string, body: ReturnBody, opts?: RequestOptions): Promise<ITransaction | null> => {
  const saved = await post<ITransaction | null>(`/transactions/${id}/return`, body, opts);
  await useAccountStore.getState().load().catch(() => {});
  return saved;
};

/** Undo and "Not returned": the mark and its refund both go. */
export const undoReturned = async (id: string, opts?: RequestOptions): Promise<ITransaction | null> => {
  const saved = await del<ITransaction | null>(`/transactions/${id}/return`, opts);
  await useAccountStore.getState().load().catch(() => {});
  return saved;
};
