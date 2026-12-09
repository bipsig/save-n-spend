import mongoose, { Document, Schema } from "mongoose";

// An income the user said comes every month ("Expect it monthly" on Cash flow, 2.9.0 CF-4). The
// projection places it on its anchor day each month, so it needs no detected pattern.
export interface IExpectedIncome extends Document {
    userId: mongoose.Types.ObjectId;
    name: string;
    amount: number;
    /** Day of the month it arrives on, 1-31; a short month takes its last day. */
    anchorDay: number;
    /** Where it lands; it moves the projected balance only if this is a bank, cash or wallet
     *  account. Null: counted, as an unset bill account is. */
    account: mongoose.Types.ObjectId | null;
    /** The detected pattern it was confirmed from, so that pattern isn't expected twice. */
    patternKey: string | null;
}

const ExpectedIncomeSchema = new Schema<IExpectedIncome>({
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 1 },
    anchorDay: { type: Number, required: true, min: 1, max: 31 },
    account: { type: Schema.Types.ObjectId, ref: "Account", default: null },
    patternKey: { type: String, default: null },
}, { timestamps: true });

ExpectedIncomeSchema.index({ userId: 1 });

export default mongoose.model<IExpectedIncome>("ExpectedIncome", ExpectedIncomeSchema);
