import { useMemo } from "react";
import { useAccountStore } from "@/store/accounts";
import { useSession } from "@/store/session";
import { usePendingDeletes } from "@/store/pendingDeletes";
import { patch, post, type RequestOptions } from "@/lib/api";
import { applyOrder, persistOrder, wholeOrder } from "@/lib/reorder";
import type { KeyHolder } from "@/lib/idempotency";
import formatMoney from "@/lib/money";
import type { AccountType, IAccount, ITransaction, InvestedHow } from "@save-n-spend/types";

export { ACCOUNT_TYPE_LABEL, accountSubline } from "@/lib/accountLabels";
export { ACCOUNT_GROUPS, groupAccounts, type AccountGroup } from "@/lib/accountGroups";

// Filtered here, not just at the manage-accounts screen, so a "deleted" account
// disappears from every picker built on this hook (Add Transaction, split rows) the
// instant it's confirmed — not just from its own list. `useAccountById`/`accountById`
// deliberately do NOT filter: a transaction that already points at an account being
// deleted should keep showing its real name for the whole grace window, not fall back
// to a placeholder for something that hasn't actually been deleted yet.
/**
 * A person account's balance in words. It is a receivable, not spendable funds, so "available"
 * would read backwards — and a bare "-₹340" doesn't say who is owed. Positive = they owe you.
 */
export const owedLine = (balance: number): string => {
  if (balance === 0) return "Settled up";
  return balance > 0 ? `Owes you ${formatMoney(balance)}` : `You owe ${formatMoney(-balance)}`;
};

export const useAccounts = () : IAccount[] => {
  const list = useAccountStore((s) => s.list);
  const pending = usePendingDeletes((s) => s.keys);
  // A holding being deleted is an account too.
  return useMemo(() => list.filter((a) => !pending.has(`account:${a._id}`) && !pending.has(`investment:${a._id}`)), [list, pending]);
}

// One account by id, reactive — re-renders when accounts load/change.
export const useAccountById = (id: string | null | undefined) : IAccount | undefined => {
  return useAccountStore((s) => (id ? s.list.find((c) => c._id === id) : undefined))
}

// One account by id, NON-reactive — for imperative code outside render (submit handlers).
export const accountById = (id: string | null | undefined): IAccount | undefined =>
  id ? useAccountStore.getState().list.find((c) => c._id === id) : undefined;

export const useDefaultAccount = () : IAccount | undefined => {
  const defaultAccountId = useSession((s) => s.user?.prefs.defaultAccount);
  return useAccountById (defaultAccountId);
}

// Mutations (Manage accounts).
// Each one refetches the list rather than patching it locally: the server owns
// `balance`, so a locally-spliced account could show a stale one.

export type AccountDraft = {
  name: string;
  type: AccountType;
  /** Paise. The opening figure. To correct the balance later, see `syncAccountBalance`. */
  startingBalance: number;
  icon?: string;
  color?: string;
  /** Only for type "investment" — the hub's grouping key (SIP / Mutual Fund / …). */
  investmentKind?: string;
  /** Investments: what it's worth today, when that differs from `startingBalance` (which is
   *  then what's been invested so far). */
  currentValue?: number;
  /** Investments: when the opening amount started going in (ISO), and how. */
  investedSince?: string;
  investedHow?: InvestedHow;
};

/** Null when the reply had no record (see lib/replayed.ts): the account exists, and the store
 *  this reloads holds it. */
export const createAccount = async (draft: AccountDraft, opts?: RequestOptions): Promise<IAccount | null> => {
  const created = await post<IAccount | null>("/accounts", draft, opts);
  await useAccountStore.getState().load();
  return created ?? null;
};

// Deliberately no `startingBalance`: it is a term in the balance the server
// maintains, so editing it after the fact would silently restate every total.
// Correcting the CURRENT balance is `syncAccountBalance` below, which goes through
// a separate endpoint precisely so it can never happen by accident during a rename.
export const updateAccount = async (
  id: string,
  patchBody: { name?: string; type?: AccountType; icon?: string; color?: string; investmentKind?: string }
): Promise<IAccount> => {
  const saved = await patch<IAccount>(`/accounts/${id}`, patchBody);
  await useAccountStore.getState().load();
  return saved;
};

// Reconcile against what the bank actually says. `balance` is the TARGET figure in
// paise — the number the user is reading off their banking app — not a difference:
// the server works out the gap and records it as an adjustment, so the balance stays
// the sum of its history instead of becoming a number someone typed over the top.
//
// Signed, because a credit card's balance is negative as it is used.
//
// `reason` says what the figure is (gaps row 169): "value" from Revalue, "correction" from the
// edit sheet's balance field, so a fixed typo doesn't move a holding's "Last updated". Left
// out, the server reads a holding's sync as a value, as every app up to 2.9.1 sent it.
//
// The key is signed here, from the body that is sent: Revalue and the edit sheet share one
// holder per account, and a value and a correction of the same figure are two intents.
export const syncAccountBalance = async (
  id: string,
  balance: number,
  note: string | undefined,
  keys: KeyHolder,
  reason?: AdjustmentReason,
): Promise<void> => {
  const path = `/accounts/${id}/balance`;
  const body = { balance, ...(note ? { note } : {}), ...(reason ? { reason } : {}) };
  await patch<IAccount>(path, body, { idempotencyKey: keys.keyFor("PATCH", path, body) });
  await useAccountStore.getState().load();
};

export type AdjustmentReason = NonNullable<ITransaction["adjustmentReason"]>;

/**
 * Writes the user's account order as `ids` reads front to back. Must be every live account:
 * the server ranks by position in the array, so a partial list leaves the ones it omits
 * colliding with the ones it sets.
 *
 * The store moves first and does NOT refetch on success — a tap that waits out a round trip
 * before the row moves doesn't read as moving anything, and the order is the client's own
 * answer anyway.
 */
export const reorderAccounts = async (ids: string[]): Promise<void> => {
  useAccountStore.setState((s) => ({ list: applyOrder(s.list, ids) }));

  try {
    await persistOrder("/accounts/reorder", wholeOrder(useAccountStore.getState().list, ids));
  } catch (error) {
    // On screen is now a claim the server never accepted, and more taps may have landed
    // since — so the state to return to is the server's, not this call's starting point.
    await useAccountStore.getState().load().catch(() => {});
    throw error;
  }
};
