import type { ClientSession, Types } from "mongoose";
import type { TokenPair } from "@snack-n-sweat/types";
import { MAX_SESSIONS, REFRESH_TOKEN_TTL_DAYS, RETIRED_TOKENS_KEPT } from "../constants";
import Session from "../models/Session";
import User from "../models/User";
import { hashToken, newRefreshToken, signAccessToken } from "../utils/tokens";

const expiry = (from: Date): Date => new Date(from.getTime() + REFRESH_TOKEN_TTL_DAYS * 86_400_000);

/** A new session for a phone that just signed in, and its pair. Drops the oldest past the cap. */
export const startSession = async (userId: Types.ObjectId, { session, loginTime }: { session?: ClientSession; loginTime?: Date } = {}): Promise<TokenPair> => {
    const now = new Date();
    const { token, hash } = newRefreshToken();
    await Session.create([{ userId, tokenHash: hash, createdAt: now, lastUsedAt: now, expiresAt: expiry(now) }], { session });
    const extra = await Session.find({ userId }, { _id: 1 }, { session }).sort({ createdAt: -1, _id: -1 }).skip(MAX_SESSIONS).lean();
    if (extra.length) await Session.deleteMany({ _id: { $in: extra.map((s) => s._id) } }, { session });
    return { accessToken: signAccessToken(String(userId), loginTime ?? now), refreshToken: token };
};

export type RotateResult = { ok: true; pair: TokenPair } | { ok: false; reused: boolean };

/**
 * Swaps a refresh token for a new pair. The old token is retired in the same write, so two
 * refreshes with one token can't both win. A retired token sent again means someone else holds
 * it: every session of that user ends and every access token issued so far stops working.
 * Each refresh also moves the session's expiry 30 days on.
 *
 * shortcut: only the last 20 rotations per session are remembered as retired; an older one is
 * just "unknown" (401 without the sign-out). Fine for hourly refreshes; keep a family id if needed.
 */
export const rotateSession = async (refreshToken: string): Promise<RotateResult> => {
    const now = new Date();
    const hash = hashToken(refreshToken);
    const next = newRefreshToken();
    const updated = await Session.findOneAndUpdate(
        { tokenHash: hash, expiresAt: { $gt: now } },
        { $set: { tokenHash: next.hash, lastUsedAt: now, expiresAt: expiry(now) }, $push: { retiredHashes: { $each: [hash], $slice: -RETIRED_TOKENS_KEPT } } },
        { new: true },
    ).lean();
    if (updated) {
        // A closed account has no sessions, but refuse it here too rather than rely on that.
        const user = await User.exists({ _id: updated.userId, deactivatedAt: null });
        if (!user) {
            await Session.deleteMany({ userId: updated.userId });
            return { ok: false, reused: false };
        }
        return { ok: true, pair: { accessToken: signAccessToken(String(updated.userId), now), refreshToken: next.token } };
    }
    const stolen = await Session.findOne({ retiredHashes: hash }, { userId: 1 }).lean();
    if (stolen) {
        await endEverySession(stolen.userId);
        return { ok: false, reused: true };
    }
    return { ok: false, reused: false };
};

/**
 * Deletes every session of the user, then returns the time to stamp as `tokensValidAfter`. In
 * that order on purpose: a refresh that wins against the wipe signs its access token with a time
 * read before it wrote its session, so before the wipe, so at or before this cutoff, and
 * `protect` refuses it. With the time read first, that token would fall after the cutoff and
 * outlive the sign-out (rulings check D1).
 */
export const cutoffAfterWipe = async (userId: Types.ObjectId, session?: ClientSession): Promise<Date> => {
    await Session.deleteMany({ userId }, { session });
    return new Date();
};

/** Signs the user out everywhere: every session goes, and every access token issued so far is refused. */
export const endEverySession = async (userId: Types.ObjectId, session?: ClientSession): Promise<void> => {
    const cutoff = await cutoffAfterWipe(userId, session);
    await User.updateOne({ _id: userId }, { $set: { tokensValidAfter: cutoff } }, { session });
};

/** Ends the session this refresh token belongs to, if any. */
export const endSession = async (refreshToken: string): Promise<void> => {
    await Session.deleteOne({ tokenHash: hashToken(refreshToken) });
};
