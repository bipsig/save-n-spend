import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

// One row per `Idempotency-Key` a user sent (middleware/idempotency), Save n Spend's design on
// snw-api's own connection. The claim is inserted before the handler runs; `committed` is set
// inside the write's own transaction (utils/inTransaction), so it is true exactly when the write
// landed. `body` is the stored reply, so an erase deletes these rows too.
export interface IIdempotencyRecord {
    userId: Types.ObjectId;
    key: string;
    /** Method and route pattern, e.g. `PATCH /snw/api/v1/meals/:id`. */
    route: string;
    /** sha256 of the path parameters, query and body as sent. */
    bodyHash: string;
    status: "in_progress" | "done";
    committed: boolean;
    attempt: string;
    lockedUntil: Date;
    statusCode: number | null;
    body: string | null;
    createdAt: Date;
}

export const IDEMPOTENCY_TTL_SECONDS = 90 * 24 * 60 * 60;

const IdempotencyRecordSchema = new Schema<IIdempotencyRecord>({
    userId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    route: { type: String, required: true },
    bodyHash: { type: String, required: true },
    status: { type: String, enum: ["in_progress", "done"], required: true },
    committed: { type: Boolean, default: false },
    attempt: { type: String, required: true },
    lockedUntil: { type: Date, required: true },
    statusCode: { type: Number, default: null },
    body: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
}, { versionKey: false });

IdempotencyRecordSchema.index({ userId: 1, key: 1 }, { unique: true });
IdempotencyRecordSchema.index({ createdAt: 1 }, { expireAfterSeconds: IDEMPOTENCY_TTL_SECONDS });

export default snwConnection.model<IIdempotencyRecord>("IdempotencyRecord", IdempotencyRecordSchema, "snw_idempotencyrecords");
