import type { AccountType, BillFrequency, CategoryKind, TransactionType, TripStatus } from "@save-n-spend/types";

// The values each enum may take, once: route schemas use `z.enum(X)`, models `enum: [...X]`.
// packages/types can't be loaded at runtime, so its unions stay; the checks below fail the
// typecheck when the two drift apart.

export const ACCOUNT_TYPES = ["bank", "credit_card", "cash", "wallet", "person", "investment"] as const;
export const TRANSACTION_TYPES = ["expense", "income", "transfer", "positiveAdjustment", "negativeAdjustment"] as const;
export const ADJUSTMENT_TYPES = ["positiveAdjustment", "negativeAdjustment"] as const;
/** What a balance sync says its adjustment is (gaps row 169). */
export const ADJUSTMENT_REASONS = ["value", "correction"] as const;
/** The types a list or summary filter can ask for (adjustments are bookkeeping). */
export const LISTED_TYPES = ["expense", "income", "transfer"] as const;
export const PAYMENT_MODES = ["cash", "upi", "card", "transfer"] as const;
export const BILL_FREQUENCIES = ["monthly", "yearly"] as const;
export const CATEGORY_KINDS = ["expense", "income"] as const;
export const TRIP_STATUSES = ["active", "closed"] as const;
export const INVESTED_HOW = ["sip", "lump"] as const;
export const TRIP_SETTLE_DIRECTIONS = ["received", "paid"] as const;

/** The icon and colour an account gets when it's created without them: the app's own picks
 *  for each type (EditAccountSheet's TYPES), so the Cash account made at sign-up looks like one
 *  made in the app. */
export const ACCOUNT_LOOK: Record<(typeof ACCOUNT_TYPES)[number], { icon: string; color: string }> = {
    bank: { icon: "bank", color: "info" },
    credit_card: { icon: "card", color: "info" },
    cash: { icon: "payments", color: "info" },
    wallet: { icon: "wallet", color: "info" },
    person: { icon: "person", color: "info" },
    investment: { icon: "investments", color: "info" },
};
/** A category's, matching what the app draws for one without them. */
export const CATEGORY_LOOK = { icon: "more", color: "accent" } as const;

/** Money that can pay a bill today. A card's balance is debt, and neither a holding nor a
 *  friend pays the rent. */
export const SPENDABLE_TYPES = ["bank", "cash", "wallet"] as const;
/** Your own accounts that money is paid from: the spendable ones and cards (a trip expense
 *  can go on a card). */
export const OWN_TYPES = [...SPENDABLE_TYPES, "credit_card"] as const;

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <T extends true>(_: T) => _;
same<Same<(typeof ACCOUNT_TYPES)[number], AccountType>>(true);
same<Same<(typeof TRANSACTION_TYPES)[number], TransactionType>>(true);
same<Same<(typeof BILL_FREQUENCIES)[number], BillFrequency>>(true);
same<Same<(typeof CATEGORY_KINDS)[number], CategoryKind>>(true);
same<Same<(typeof TRIP_STATUSES)[number], TripStatus>>(true);

/** Sign-in (gaps rows 249, 255). Every access token belongs to a session, lives an hour and is
 *  renewed by its refresh token, which lives 30 days from its last use. */
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_DAYS = 30;
/** How long the token a refresh replaced is still taken, for a phone that never got the reply. */
export const REFRESH_GRACE_SECONDS = 2 * 60;
export const MAX_SESSIONS = 10;
export const RETIRED_TOKENS_KEPT = 20;
