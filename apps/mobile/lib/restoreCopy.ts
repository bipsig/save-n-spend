import type { BackupCollection } from "@save-n-spend/types";

/** What Settings' restore confirm names for each collection a backup carries (gaps row 140).
 *  A Record over BACKUP_COLLECTIONS, so a collection added there must be named or left out
 *  here on purpose. Null: part of something already named, or replaced only when the file
 *  carries it (a backup made before it existed leaves the account's own). */
const NOUN: Record<BackupCollection, string | null> = {
  accounts: "account",
  categories: "category",
  transactions: "transaction",
  budgets: "budget",
  bills: "bill",
  goals: "goal",
  trips: "trip",
  tripExpenses: null,
  goalContributionLogs: null,
  expectedIncomes: null,
  recurringDismissals: null,
};

/** "account, category, transaction, budget, bill, goal, and trip": what every restore replaces. */
export const restoreReplacesList = (): string => {
  const nouns = Object.values(NOUN).filter((n): n is string => n !== null);
  return `${nouns.slice(0, -1).join(", ")}, and ${nouns.at(-1)}`;
};
