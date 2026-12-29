import mongoose, { Document, Schema } from "mongoose";
import type { FeedbackContext, FeedbackKind, FeedbackScreen, FeedbackStatus } from "@save-n-spend/types";

export interface IFeedbackDoc extends Document {
    userId: mongoose.Types.ObjectId;
    ref: string;
    kind: FeedbackKind;
    title: string;
    body: string;
    screen: FeedbackScreen | null;
    context: FeedbackContext;
    followsUp: mongoose.Types.ObjectId | null;
    crashRef: string | null;
    status: FeedbackStatus;
    fixedIn: string | null;
    reply: string | null;
    repliedAt: Date | null;
    statusChangedAt: Date | null;
    /** The gaps.md row (`SNS-<n>`) it became, set at triage. Never shown to the sender. */
    ticket: number | null;
    createdAt: Date;
    updatedAt: Date;
}

const ContextSchema = new Schema<FeedbackContext>({
    appVersion: String,
    build: String,
    os: String,
    model: String,
    timeZone: String,
    deviceTimeZone: String,
    fromScreen: String,
    recentRefs: { type: [String], default: undefined },
    privacyMode: Boolean,
    offline: Boolean,
}, { _id: false });

// No TTL: reports are the backlog, and one is about 3 KB. Not in backup or restore
// (services/backupService lists its collections by hand), so a restore can't wipe them.
const FeedbackSchema = new Schema<IFeedbackDoc>({
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    ref: { type: String, required: true },
    kind: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: "" },
    screen: { type: String, default: null },
    context: { type: ContextSchema, default: () => ({}) },
    followsUp: { type: Schema.Types.ObjectId, default: null },
    crashRef: { type: String, default: null },
    status: { type: String, default: "received" },
    fixedIn: { type: String, default: null },
    reply: { type: String, default: null },
    repliedAt: { type: Date, default: null },
    statusChangedAt: { type: Date, default: null },
    ticket: { type: Number, default: null },
}, { timestamps: true });

FeedbackSchema.index({ userId: 1, createdAt: -1 });
FeedbackSchema.index({ status: 1, createdAt: 1 });
FeedbackSchema.index({ ref: 1 }, { unique: true });

export default mongoose.model<IFeedbackDoc>("Feedback", FeedbackSchema);
