import mongoose, { Document, Schema } from "mongoose";

export interface IBudget extends Document {
    userId: mongoose.Types.ObjectId;
    category: mongoose.Types.ObjectId;
    /** `YYYY-MM`. For a repeating budget, the first month it covers. */
    month: string;
    limit: number;
    /** Covers every month from `month` until `endMonth`. A one-month budget (false, or missing
     *  on a row saved before 2.9.0) covers `month` alone and wins over a repeating one there. */
    repeat: boolean;
    /** The last month a repeating budget covers; null while it runs on. */
    endMonth: string | null;
}

const BudgetSchema = new Schema<IBudget>({
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    category: { type: Schema.Types.ObjectId, ref: "Category", required: true },
    month: { type: String, required: true },
    limit: { type: Number, required: true, min: 0 },
    repeat: { type: Boolean, default: false },
    endMonth: { type: String, default: null },
}, { timestamps: true })

// Before 2.9.0 the key was {userId, category, month}; services/budgetIndex.ts swaps the indexes.
export const BUDGET_INDEX_NAME = "budget_month_repeat_unique";
export const LEGACY_BUDGET_INDEX_NAME = "userId_1_category_1_month_1";
BudgetSchema.index({ userId: 1, category: 1, month: 1, repeat: 1 }, { unique: true, name: BUDGET_INDEX_NAME });

export default mongoose.model<IBudget>("Budget", BudgetSchema);
