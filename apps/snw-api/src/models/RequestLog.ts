import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

// One row per Snack n Sweat request: where, who, what came back, how long. Never a body or a
// query, so no food, weight or email lands here. An `app` row is an error the phone reported:
// `route` is its screen pattern and `status` is null.
export type LogSource = "api" | "app";

export interface IRequestLog {
    source: LogSource;
    requestId: string | null;
    userId: Types.ObjectId | null;
    route: string;
    status: number | null;
    durationMs: number | null;
    message: string | null;
    stack: string | null;
    appVersion: string | null;
    createdAt: Date;
}

/** A week, as Save n Spend keeps its own. */
export const LOG_RETENTION_SECONDS = 7 * 24 * 60 * 60;

const RequestLogSchema = new Schema<IRequestLog>({
    // Rows written before `source` existed read as api.
    source: { type: String, enum: ["api", "app"], default: "api" },
    requestId: { type: String, default: null },
    userId: { type: Schema.Types.ObjectId, default: null },
    route: { type: String, required: true },
    status: { type: Number, default: null },
    durationMs: { type: Number, default: null },
    message: { type: String, default: null },
    stack: { type: String, default: null },
    appVersion: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
}, { versionKey: false });

RequestLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: LOG_RETENTION_SECONDS });
RequestLogSchema.index({ requestId: 1 });
RequestLogSchema.index({ userId: 1, createdAt: -1 });

export default snwConnection.model<IRequestLog>("RequestLog", RequestLogSchema, "snw_requestlogs");
