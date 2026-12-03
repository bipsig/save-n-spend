import mongoose, { Document, Schema } from "mongoose";
import { BILL_FREQUENCIES } from "../constants";

export interface IBill extends Document {
    userId: mongoose.Types.ObjectId;
    name: string;
    amount: number;
    category: mongoose.Types.ObjectId | null;
    account?: mongoose.Types.ObjectId;
    // When set, this is a recurring contribution (a SIP): marking it paid moves money into
    // this investment account as a transfer, not an expense. See billController.markBillPaid.
    toInvestment?: mongoose.Types.ObjectId;
    /** Set when the holding a SIP pays into is archived: no reminders, no warnings and no
     *  payment until the bill is pointed at another holding (gaps row 6). */
    pausedAt?: Date | null;
    dueDate: Date;
    /** The due day as `YYYY-MM-DD`, from 2.8.9 (utils/calendarDays); `dueDate` is still written
     *  as its midnight in the account zone, for older readers. */
    dueDay?: string;
    /** `dueDate` as written with `dueDay`, from 2.9.0: the day holds while they match (utils/calendarDays). */
    dueDayAt?: Date;
    /** The day of the month a recurring bill is due on (1-31). A short month clamps the due
     *  day, never this: a bill on the 31st is due 28 Feb, then 31 Mar. */
    anchorDay?: number;
    /** The due day of the occurrence last paid or skipped. `null` on a bill created from 2.8.9
     *  that has not been settled yet; absent on older bills (billService.settledThrough). */
    settledDue?: string | null;
    lastPaidAt: Date | null;
    status: "pending" | "paid";
    recurring: boolean;
    frequency?: "monthly" | "yearly";
    reminderDays?: number;
}

const BillSchema = new Schema<IBill>({
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    category: { type: Schema.Types.ObjectId, ref: "Category", default: null },
    account: { type: Schema.Types.ObjectId, ref: "Account" },
    toInvestment: { type: Schema.Types.ObjectId, ref: "Account" },
    pausedAt: { type: Date, default: null },
    dueDate: { type: Date, required: true },
    dueDay: { type: String },
    dueDayAt: { type: Date },
    anchorDay: { type: Number, min: 1, max: 31 },
    settledDue: { type: String },
    lastPaidAt: { type: Date, default: null },
    status: { type: String, enum: ["pending", "paid"], default: "pending" },
    recurring: { type: Boolean, default: false },
    frequency: { type: String, enum: [...BILL_FREQUENCIES] },
    reminderDays: { type: Number, min: 0 }
}, { timestamps: true })

BillSchema.index({ userId: 1, dueDate: 1 });

export default mongoose.model<IBill>("Bill", BillSchema);
