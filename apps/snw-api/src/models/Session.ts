import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

// One per signed-in phone. Holds only SHA-256 hashes of refresh tokens: the token itself is sent
// once and never stored. `retiredHashes` are the tokens this session was rotated away from, so
// one sent again is recognised as stolen or replayed (every session of the user then ends).
export interface ISession {
    userId: Types.ObjectId;
    tokenHash: string;
    retiredHashes: string[];
    createdAt: Date;
    lastUsedAt: Date;
    expiresAt: Date;
}

const SessionSchema = new Schema<ISession>({
    userId: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true },
    retiredHashes: { type: [String], default: [] },
    createdAt: { type: Date, default: () => new Date() },
    lastUsedAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, required: true },
}, { versionKey: false });

SessionSchema.index({ tokenHash: 1 }, { unique: true });
SessionSchema.index({ retiredHashes: 1 });
SessionSchema.index({ userId: 1, createdAt: 1 });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default snwConnection.model<ISession>("Session", SessionSchema, "snw_sessions");
