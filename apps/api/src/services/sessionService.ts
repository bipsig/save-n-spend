import { createHash, randomBytes } from "crypto";
import type { ClientSession, Types } from "mongoose";
import type { AuthTokens } from "@save-n-spend/types";
import {
    ACCESS_TOKEN_TTL_SECONDS, MAX_SESSIONS, REFRESH_GRACE_SECONDS, REFRESH_TOKEN_TTL_DAYS, RETIRED_TOKENS_KEPT,
} from "../constants";
import Session from "../models/Session";
import User, { type IUser } from "../models/User";
import { generateAccessToken } from "../utils/generateAccessToken";

// Refresh sessions (gaps row 249, .audit/design-sns-249-refresh.md section 5).

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export const newRefreshToken = (): { token: string; hash: string } => {
    const token = randomBytes(32).toString("base64url");
    return { token, hash: hashToken(token) };
};

const expiry = (from: Date): Date => new Date(from.getTime() + REFRESH_TOKEN_TTL_DAYS * 86_400_000);

type Signer = Pick<IUser, "_id" | "name" | "email">;

const tokensFor = (user: Signer, sid: Types.ObjectId, refreshToken: string, loginTime: Date): AuthTokens => ({
    accessToken: generateAccessToken(user, { sid: String(sid), loginTime }),
    refreshToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
});

/** An access token for a session that keeps its refresh token (change password). */
export const accessFor = (user: Signer, sid: string, loginTime: Date): Pick<AuthTokens, "accessToken" | "expiresIn"> => ({
    accessToken: generateAccessToken(user, { sid, loginTime }),
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
});

/**
 * A new session for a phone that just signed in. Past MAX_SESSIONS the oldest go. `movedFrom`
 * (POST /auth/session) is unique per user, so a second session for one 7-day token throws a
 * duplicate key before anything is evicted.
 */
export const startSession = async (user: Signer, { session, movedFrom }: { session?: ClientSession; movedFrom?: string } = {}): Promise<AuthTokens> => {
    const now = new Date();
    const { token, hash } = newRefreshToken();
    const [created] = await Session.create([{ userId: user._id, tokenHash: hash, movedFrom: movedFrom ?? null, createdAt: now, lastUsedAt: now, expiresAt: expiry(now) }], { session });
    const extra = await Session.find({ userId: user._id }, { _id: 1 }, { session }).sort({ createdAt: -1, _id: -1 }).skip(MAX_SESSIONS).lean();
    if (extra.length) await Session.deleteMany({ _id: { $in: extra.map((s) => s._id) } }, { session });
    return tokensFor(user, created._id, token, now);
};

/**
 * A repeated POST /auth/session whose earlier reply never reached the phone: gives the session
 * that move made a new token, in one write, if it was never refreshed. Null when there is none
 * or it was refreshed (the phone got that reply). The replaced token goes to `restartedHashes`:
 * the phone that lost the reply never sends it, so a refresh with it means a second holder of
 * the 7-day token (a copy, or the owner a copy displaced), and rotateSession ends the session.
 * Once RETIRED_TOKENS_KEPT tokens are kept, a repeat misses and gets the caller's 409, so a copy
 * can't push the owner's token out of the list. No phone loses that many replies in a row.
 */
export const restartMove = async (user: Signer, movedFrom: string): Promise<AuthTokens | null> => {
    const now = new Date();
    const { token, hash } = newRefreshToken();
    const restarted = await Session.findOneAndUpdate(
        {
            userId: user._id, movedFrom, rotatedAt: null, retiredHashes: { $size: 0 },
            [`restartedHashes.${RETIRED_TOKENS_KEPT - 1}`]: { $exists: false },
        },
        // One stage, so "$tokenHash" reads the token being replaced, not the new one.
        [{
            $set: {
                tokenHash: hash, lastUsedAt: now, expiresAt: expiry(now),
                restartedHashes: { $concatArrays: [{ $ifNull: ["$restartedHashes", []] }, ["$tokenHash"]] },
            },
        }],
        { new: true, projection: { _id: 1 } },
    ).lean();
    return restarted && tokensFor(user, restarted._id, token, now);
};

/**
 * Deletes the user's sessions (all, or all but `except`), then returns the cutoff to stamp as
 * `tokensValidAfter`. Read after the delete and 1 ms on, because protect's test is strict: a
 * refresh that wrote before the delete signed its token with an earlier time, so it is refused.
 * Tokens the caller issues itself should be signed with the cutoff.
 */
export const wipeSessions = async (userId: Types.ObjectId | string, { except, session }: { except?: string; session?: ClientSession } = {}): Promise<Date> => {
    await Session.deleteMany({ userId, ...(except ? { _id: { $ne: except } } : {}) }, { session });
    return new Date(Date.now() + 1);
};

export type RotateResult = { ok: true; tokens: AuthTokens } | { ok: false; replayed: boolean };

/**
 * Swaps a refresh token for a new pair (design 5.3): the current token rotates in one write; the
 * token just replaced is still taken once within a couple of minutes, for a phone whose reply
 * was lost; any older token of the session, that one a second time, or one a restarted move
 * replaced is a replay, which ends the session and every access token issued so far. Two
 * refreshes racing with the current token both get 200 (the second through the grace use) and
 * exactly one of the two pairs stays current; the other pair's refresh token is then a replay if
 * it is ever sent. A third racing refresh is a replay. The app sends one refresh at a time, so
 * this only matters to a copy.
 *
 * shortcut: only the last RETIRED_TOKENS_KEPT retired tokens per session are remembered; an older
 * one is "unknown" (401 without ending the session). Keep every hash if hourly refreshes make
 * that matter. Restarted tokens are never dropped: restartMove stops at RETIRED_TOKENS_KEPT.
 */
export const rotateSession = async (refreshToken: string): Promise<RotateResult> => {
    const now = new Date();
    const hash = hashToken(refreshToken);
    const next = newRefreshToken();
    const live = { expiresAt: { $gt: now } };

    let rotated = await Session.findOneAndUpdate(
        { tokenHash: hash, ...live },
        {
            $set: { tokenHash: next.hash, previousHash: hash, rotatedAt: now, lastUsedAt: now, expiresAt: expiry(now) },
            $push: { retiredHashes: { $each: [hash], $slice: -RETIRED_TOKENS_KEPT } },
        },
        { new: true },
    ).lean();

    // From the token nobody received, retired in the same write (a pipeline stage reads the
    // document as it was). Clearing `previousHash` makes this a one-time use: the same token
    // again is then only in `retiredHashes`, so it reads as a replay.
    rotated ??= await Session.findOneAndUpdate(
        { previousHash: hash, rotatedAt: { $gt: new Date(now.getTime() - REFRESH_GRACE_SECONDS * 1000) }, ...live },
        [{
            $set: {
                tokenHash: next.hash, previousHash: null, lastUsedAt: now, expiresAt: expiry(now),
                retiredHashes: { $slice: [{ $concatArrays: ["$retiredHashes", ["$tokenHash"]] }, -RETIRED_TOKENS_KEPT] },
            },
        }],
        { new: true },
    ).lean();

    if (rotated) {
        const user = await User.findById(rotated.userId).select("name email deactivatedAt").lean();
        if (!user || user.deactivatedAt) {
            await Session.deleteMany({ userId: rotated.userId });
            return { ok: false, replayed: false };
        }
        return { ok: true, tokens: tokensFor(user, rotated._id, next.token, now) };
    }

    const replayed = await Session.findOne({ $or: [{ retiredHashes: hash }, { restartedHashes: hash }] }, { userId: 1 }).lean();
    if (replayed) {
        await Session.deleteOne({ _id: replayed._id });
        const cutoff = new Date(Date.now() + 1);
        await User.updateOne({ _id: replayed.userId }, { $set: { tokensValidAfter: cutoff, tokenKept: null } });
        return { ok: false, replayed: true };
    }
    return { ok: false, replayed: false };
};

/**
 * Ends the session this refresh token is the current token of, if any. A session a move
 * restarted holds the evidence that a 7-day token has a second holder (`restartedHashes`), and
 * deleting it would turn that replay into a plain 401, so its sign-out ends every token issued
 * so far, as the replay would have.
 */
export const endSession = async (refreshToken: string): Promise<void> => {
    const ended = await Session.findOneAndDelete({ tokenHash: hashToken(refreshToken) }, { projection: { userId: 1, restartedHashes: 1 } }).lean();
    if (ended?.restartedHashes?.length) {
        await User.updateOne({ _id: ended.userId }, { $set: { tokensValidAfter: new Date(Date.now() + 1), tokenKept: null } });
    }
};
