// Deliberately NOT importing mongoose's `Date`: it shadows the global one, and
// `occurredAt` then types as a schema type rather than the JS Date it actually holds —
// which hides every `getTime`/`toISOString` the date helpers do with it.
import mongoose, { Document } from "mongoose";
import { Schema } from "mongoose";
import { ADJUSTMENT_REASONS, PAYMENT_MODES, TRANSACTION_TYPES } from "../constants";

export interface ITransaction extends Document {
    userId: mongoose.Types.ObjectId;
    type: string;
    amount: number;
    account: mongoose.Types.ObjectId;
    toAccount?: mongoose.Types.ObjectId | null;
    category?: mongoose.Types.ObjectId | null;
    title?: string | null;
    note?: string | null;
    paymentMode?: string | null;
    location?: string | null;
    receiptUrl?: string | null;
    occurredAt: Date;
    splitGroupId?: mongoose.Types.ObjectId | null;
    /** On every transaction a trip created or settled. Balances count them like any row. Totals
     *  read with `trips=entries` (the app's, services/tripEntries) count a closed trip as one
     *  Trips expense on its close day and none of its own rows. Budgets, recurring, title
     *  suggestions and the per-category reads (Insights' breakdown, a category's detail,
     *  highlights' pace and spikes) leave them out. */
    tripId?: mongoose.Types.ObjectId | null;
    /** On the transactions a trip expense generated — they're edited through the trip. */
    tripExpenseId?: mongoose.Types.ObjectId | null;
    /** A key that makes a row once only, unique per user (partial index below). Add Transaction
     *  sends one on every create, and a replay of it answers with the saved row. Trips use it
     *  too: `sw:<trip>:<key>` on imported settle-ups, `plan:<trip>:<person>` on plan reroutes.
     *  Absent on rows made any other way. */
    clientId?: string | null;
    /** Returns and warranties (2.9.0, expenses only): calendar days `YYYY-MM-DD`, or null. */
    returnBy?: string | null;
    warrantyUntil?: string | null;
    /** The day it was marked returned; return reminders stop and its warranty no longer counts. */
    returnedOn?: string | null;
    /** On a returned purchase: its refund, an income in Refunds. */
    refundId?: mongoose.Types.ObjectId | null;
    /** On a refund: the purchase it refunds. */
    refundOf?: mongoose.Types.ObjectId | null;
    /** On a bill's payment: the bill, and the due day (`YYYY-MM-DD`) of the occurrence it
     *  settled. Written by Pay only; absent on payments made before Pay wrote it (gaps row 44). */
    billId?: mongoose.Types.ObjectId | null;
    billDueDay?: string | null;
    /** On a balance sync: `"correction"` when the user fixed a figure rather than gave a new
     *  value. Absent reads as before: a value update on a holding, a correction elsewhere. */
    adjustmentReason?: "value" | "correction" | null;
};

const TransactionSchema = new Schema<ITransaction>({
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: [...TRANSACTION_TYPES], required: true },
    amount: { type: Number, required: true, min: 0 },
    account: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    toAccount: { type: Schema.Types.ObjectId, ref: "Account" },
    category: { type: Schema.Types.ObjectId, ref: "Category", default: null },
    title: { type: String, trim: true },
    note: { type: String },
    location: { type: String },
    receiptUrl: { type: String },
    paymentMode: { type: String, enum: [...PAYMENT_MODES] },
    occurredAt: { type: Schema.Types.Date, required: true },
    // Shared by every member of a split expense — the expense (the user's share) and one
    // transfer per person owed. Deleting the expense deletes the group by this key.
    splitGroupId: { type: Schema.Types.ObjectId, default: null },
    tripId: { type: Schema.Types.ObjectId, ref: "Trip", default: null },
    tripExpenseId: { type: Schema.Types.ObjectId, ref: "TripExpense", default: null },
    clientId: { type: String },
    returnBy: { type: String },
    warrantyUntil: { type: String },
    returnedOn: { type: String },
    refundId: { type: Schema.Types.ObjectId, ref: "Transaction" },
    refundOf: { type: Schema.Types.ObjectId, ref: "Transaction" },
    billId: { type: Schema.Types.ObjectId, ref: "Bill" },
    billDueDay: { type: String },
    adjustmentReason: { type: String, enum: [...ADJUSTMENT_REASONS] }
}, { timestamps: true });

TransactionSchema.index({ userId: 1, occurredAt: -1 });
TransactionSchema.index({ userId: 1, splitGroupId: 1 }, { sparse: true });
TransactionSchema.index({ userId: 1, tripId: 1 }, { sparse: true });
TransactionSchema.index({ tripExpenseId: 1 }, { sparse: true });
// The Warranties & returns list and the reminder job read only rows with a date set.
for (const field of ["returnBy", "warrantyUntil", "returnedOn"] as const) {
    TransactionSchema.index({ userId: 1, [field]: 1 }, { partialFilterExpression: { [field]: { $type: "string" } } });
}
// Review reads a period's bill payments (reviewService).
TransactionSchema.index({ userId: 1, billId: 1, occurredAt: 1 }, { partialFilterExpression: { billId: { $type: "objectId" } } });
// Partial (not sparse): only rows with a key are indexed, so the many ordinary transactions
// with clientId:undefined can't collide on unique. A replay of a saved key throws E11000
// inside the create's transaction; createTransaction answers it with the saved row (200).
TransactionSchema.index(
    { userId: 1, clientId: 1 },
    { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } }
);

export default mongoose.model<ITransaction>(
    "Transaction",
    TransactionSchema
);