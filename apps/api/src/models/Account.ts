import mongoose, { Document, Schema } from "mongoose";
import { ACCOUNT_LOOK, ACCOUNT_TYPES, INVESTED_HOW } from "../constants";

export interface IAccount extends Document {
    userId: mongoose.Types.ObjectId;
    name: string;
    type: string;
    balance: number;
    startingBalance: number;
    icon?: string
    color?: string
    investmentKind?: string
    /** Investments: when the opening amount (`startingBalance`, the cost basis at creation)
     *  started going in, and whether as a lump or monthly. Dates it for the yearly return. */
    investedSince?: Date | null
    /** The same day as `YYYY-MM-DD`, from 2.8.9 (utils/calendarDays). */
    investedSinceDay?: string | null
    /** `investedSince` as written with `investedSinceDay`, from 2.9.0 (utils/calendarDays). */
    investedSinceDayAt?: Date | null
    investedHow?: "sip" | "lump" | null
    isArchived: boolean
    /**
     * When the user last reconciled this account against their bank. Stamped even when
     * the balance already matched, because "I checked and it was right" is information
     * the user wants back — it is the difference between a stale figure and a confirmed
     * one. Absent on accounts that have never been synced.
     */
    lastSyncedAt?: Date | null
    /**
     * Where this sits in the user's own list. 0 for everything until they reorder, which
     * is why the list endpoint breaks ties on `createdAt`.
     */
    order: number
}

const AccountSchema = new Schema<IAccount>({
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: [...ACCOUNT_TYPES], required: true },
    balance: { type: Number, required: true, default: 0 },
    startingBalance: { type: Number, required: true, default: 0 },
    icon: { type: String },
    color: { type: String },
    // Only meaningful for type "investment" — the hub's grouping key (SIP / Mutual Fund / …).
    investmentKind: { type: String },
    investedSince: { type: Schema.Types.Date, default: null },
    investedSinceDay: { type: String },
    investedSinceDayAt: { type: Schema.Types.Date },
    investedHow: { type: String, enum: [...INVESTED_HOW, null], default: null },
    isArchived: { type: Boolean, default: false },
    lastSyncedAt: { type: Schema.Types.Date, default: null },
    order: { type: Number, default: 0 }
}, { timestamps: true })

// On create only, not as a schema `default`: Mongoose applies those to every document it
// reads back too, which would change what GET returns for accounts stored without them.
AccountSchema.pre("validate", function () {
    if (!this.isNew) return;
    const look = ACCOUNT_LOOK[this.type as keyof typeof ACCOUNT_LOOK];
    if (!look) return;
    this.icon ??= look.icon;
    this.color ??= look.color;
});

AccountSchema.index({ userId: 1, isArchived: 1 });

export default mongoose.model<IAccount>('Account', AccountSchema);