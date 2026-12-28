import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

// Proof of consent: one row per give, update, withdraw and erase. Only the user's id, the action,
// the notice version, the time and (on erase) the counts. Kept after an erase, by design.
export type ConsentAction = "given" | "updated" | "withdrawn" | "erased";

export interface IConsentLog {
    userId: Types.ObjectId;
    action: ConsentAction;
    noticeVersion: number;
    at: Date;
    counts: Record<string, number> | null;
}

const ConsentLogSchema = new Schema<IConsentLog>({
    userId: { type: Schema.Types.ObjectId, required: true },
    action: { type: String, enum: ["given", "updated", "withdrawn", "erased"], required: true },
    noticeVersion: { type: Number, required: true },
    at: { type: Date, default: () => new Date() },
    counts: { type: Schema.Types.Mixed, default: null },
}, { versionKey: false });

ConsentLogSchema.index({ userId: 1, at: 1 });

export default snwConnection.model<IConsentLog>("ConsentLog", ConsentLogSchema, "snw_consentlogs");
