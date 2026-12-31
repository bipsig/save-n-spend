import mongoose, { Schema } from "mongoose";

// One per signed-in phone (gaps row 249): a sign-in starts it, each refresh rotates its token,
// a replayed token ends it. Only SHA-256 hashes are kept; the refresh token is sent once.
export interface ISession {
    userId: mongoose.Types.ObjectId;
    tokenHash: string;
    /** The token the last refresh replaced, still taken for REFRESH_GRACE_SECONDS after `rotatedAt`. */
    previousHash: string | null;
    rotatedAt: Date | null;
    /** Earlier tokens of this session, newest last, so one sent again is known as a replay. */
    retiredHashes: string[];
    /** Tokens a repeated POST /auth/session replaced before any refresh. Only someone who got that
     *  reply can send one, so it is a replay too. Not written since gaps row 255 removed the move;
     *  still read for the sessions it made. */
    restartedHashes: string[];
    /** The `loginTime` of the 7-day token POST /auth/session moved here. Not written since gaps
     *  row 255. */
    movedFrom: string | null;
    createdAt: Date;
    lastUsedAt: Date;
    expiresAt: Date;
}

const SessionSchema = new Schema<ISession>({
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    tokenHash: { type: String, required: true },
    previousHash: { type: String, default: null },
    rotatedAt: { type: Date, default: null },
    retiredHashes: { type: [String], default: [] },
    restartedHashes: { type: [String], default: [] },
    movedFrom: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
    lastUsedAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, required: true },
}, { versionKey: false });

SessionSchema.index({ tokenHash: 1 }, { unique: true });
SessionSchema.index({ previousHash: 1 }, { partialFilterExpression: { previousHash: { $type: "string" } } });
SessionSchema.index({ retiredHashes: 1 });
SessionSchema.index({ restartedHashes: 1 });
SessionSchema.index({ userId: 1, createdAt: 1 });
SessionSchema.index({ userId: 1, movedFrom: 1 }, { unique: true, partialFilterExpression: { movedFrom: { $type: "string" } } });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model<ISession>("Session", SessionSchema);
