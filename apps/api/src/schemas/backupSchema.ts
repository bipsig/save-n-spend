import type { BACKUP_COLLECTIONS as SharedCollections, BackupCollection } from "@save-n-spend/types";
import { z } from "./z";
import { timeZone } from "./fields";

/** packages/types' list (the API can't load it at runtime, see fields.ts' NAME_MIN); the
 *  `typeof` type fails the typecheck if the two differ. */
export const BACKUP_COLLECTIONS: typeof SharedCollections = [
    "accounts", "categories", "transactions", "budgets", "bills", "goals",
    "trips", "tripExpenses", "goalContributionLogs", "expectedIncomes", "recurringDismissals",
] as const;

/** Absent from a file made before they were backed up: restore then leaves the user's own. */
export const KEPT_WHEN_ABSENT: ReadonlySet<BackupCollection> = new Set(["goalContributionLogs", "expectedIncomes", "recurringDismissals"]);

// The same sentence schemas/errorMap gives any other fault in the file.
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "That doesn't look like a Save n Spend backup file");

// Loose, not per-field: every document keeps whatever it was exported with, and
// Mongoose's own model schema is the real validator once insertMany runs inside the
// restore transaction. This only has to reject garbage before that transaction opens.
const backupDoc = z.looseObject({ _id: objectId });

const docs = z.array(backupDoc);
const collections = {
    accounts: docs,
    categories: docs,
    transactions: docs,
    budgets: docs,
    bills: docs,
    goals: docs,
    // Added with trips; absent from older backups, which still restore.
    trips: docs.optional(),
    tripExpenses: docs.optional(),
    // Added later; see KEPT_WHEN_ABSENT.
    goalContributionLogs: docs.optional(),
    expectedIncomes: docs.optional(),
    recurringDismissals: docs.optional(),
} satisfies Record<BackupCollection, z.ZodType>;

export const backupPayloadSchema = z.object({
    version: z.literal(1),
    exportedAt: z.iso.datetime(),
    preferences: z.looseObject({
        // INR only (gaps row 172); every backup written so far says "INR".
        currency: z.literal("INR"),
        timeZone,
        notifications: z.looseObject({}),
        defaultAccount: objectId.nullable().optional(),
    }),
    ...collections,
});

// The server-side half of the destructive-action guard — a defense-in-depth check
// against an accidental or retried POST, alongside the client's own hold-to-confirm.
// The top level is strict (every backup ever exported has exactly these keys); the
// documents and preferences inside stay loose.
export const restoreSchemas = {
    body: backupPayloadSchema.extend({ confirm: z.literal(true) }).strict(),
};

export type BackupPayload = z.infer<typeof backupPayloadSchema>;
