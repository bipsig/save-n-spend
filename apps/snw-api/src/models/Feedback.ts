import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

// A report sent from Report a problem (SNW-49), Save n Spend's Feedback model (SNS-250) on
// snw-api's own connection. The words are the user's own, kept as typed; the context holds
// only what the user left ticked, and never a figure, a food or the phone's name.

export type FeedbackKind = "bug" | "idea" | "other";
export type FeedbackStatus = "received" | "looking" | "fixed" | "wontDo";

export type FeedbackContext = {
    appVersion?: string;
    build?: string;
    os?: string;
    model?: string;
    timeZone?: string;
    deviceTimeZone?: string;
    fromScreen?: string;
    recentRefs?: string[];
    privacyMode?: boolean;
    offline?: boolean;
};

export interface IFeedback {
    userId: Types.ObjectId;
    ref: string;
    kind: FeedbackKind;
    title: string;
    body: string;
    screen: string | null;
    context: FeedbackContext;
    followsUp: Types.ObjectId | null;
    crashRef: string | null;
    status: FeedbackStatus;
    fixedIn: string | null;
    reply: string | null;
    repliedAt: Date | null;
    statusChangedAt: Date | null;
    /** The gaps-snw.md row (`SNW-<n>`) it became, set at triage. Never shown to the sender. */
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

// No TTL: reports are the backlog, and one is about 3 KB. In the JSON export (ruling Q8), never
// in a restore. A closed account's reports stay, as everything else of it does (SNW-30).
const FeedbackSchema = new Schema<IFeedback>({
    userId: { type: Schema.Types.ObjectId, required: true },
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
}, { timestamps: true, versionKey: false });

FeedbackSchema.index({ userId: 1, createdAt: -1 });
FeedbackSchema.index({ status: 1, createdAt: 1 });
FeedbackSchema.index({ ref: 1 }, { unique: true });

export default snwConnection.model<IFeedback>("Feedback", FeedbackSchema, "snw_feedback");
