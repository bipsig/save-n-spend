import mongoose, { Document, Schema } from "mongoose";

// An income the user said comes every month ("Expect it monthly" on Cash flow, 2.9.0 CF-4). The
// projection places it on its anchor day each month, so it needs no detected pattern.
export interface IExpectedIncome extends Document {
    userId: mongoose.Types.ObjectId;
    name: string;
    amount: number;
    /** Day of the month it arrives on, 1-31; a short month takes its last day. */
    anchorDay: number;
    /** Where it lands: a bank, cash or wallet account, the kinds cash flow counts (the API
     *  refuses others from 2.9.0 on, verify X3). Null: counted, as an unset bill account is. */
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
// One expected income per detected pattern, so two saves at once can't both land (verify-2.9.0
// X1). Hand-added ones have no pattern and are left out. Built by mongoose's autoIndex at boot;
// if old duplicates exist the build fails, which is logged, and the check in createIncome
// still refuses a third.
export const PATTERN_INDEX_NAME = "userId_1_patternKey_1_unique";
ExpectedIncomeSchema.index({ userId: 1, patternKey: 1 }, { unique: true, partialFilterExpression: { patternKey: { $type: "string" } }, name: PATTERN_INDEX_NAME });

const ExpectedIncome = mongoose.model<IExpectedIncome>("ExpectedIncome", ExpectedIncomeSchema);
ExpectedIncome.on("index", (err?: Error) => {
    // The code only: Mongo's text names the duplicate key, which is user data.
    if (!err) return;
    const code = (err as { code?: number }).code;
    console.error(`ExpectedIncome index build failed (code ${code ?? "?"})${code === 11000 ? ": two expected incomes share a suggestion; remove one and restart" : ""}`);
});

export default ExpectedIncome;
