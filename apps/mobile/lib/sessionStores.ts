// The stores a signed-in session holds outside the query cache, loaded and dropped together,
// so no path (sign-in, sign-out, a restore) can leave one of them behind (gaps row 107).
import * as offlineCache from "@/lib/offlineCache";
import { useAccountStore } from "@/store/accounts";
import { useCategoryStore } from "@/store/categories";
import { useNotifications } from "@/store/notifications";
import { nextSessionGeneration } from "@/store/session";
import { useTitleSuggestionStore } from "@/store/titleSuggestions";
import { useTripNameStore } from "@/store/tripNames";

/** Every store's first load. Trip names load on first use. Never rejects: a store that can't
 *  load offline keeps its empty state, and the saved copy (if any) already landed. */
export const loadSessionStores = (): Promise<void> =>
  Promise.all([
    useCategoryStore.getState().load().catch(() => {}),
    useAccountStore.getState().load().catch(() => {}),
    useNotifications.getState().load(),
    useTitleSuggestionStore.getState().load().catch(() => {}),
  ]).then(() => {});

export const resetSessionStores = (): void => {
  useCategoryStore.getState().reset();
  useAccountStore.getState().reset();
  useNotifications.getState().reset();
  useTitleSuggestionStore.getState().reset();
  useTripNameStore.getState().reset();
};

/**
 * After a restore replaced the account's data: loads still on their way are dropped, the saved
 * copies (pre-restore answers) are cleared, and every store starts again. The restore's own
 * write already refreshes the screens' reads.
 */
export const reloadSession = async (): Promise<void> => {
  nextSessionGeneration();
  resetSessionStores();
  await offlineCache.clearAll();
  await loadSessionStores();
};
