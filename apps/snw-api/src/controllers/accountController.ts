import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import type { ConsentReply, MeReply, TokenPair } from "@snack-n-sweat/types";
import { snwSaltRounds } from "../config/env";
import type { Valid } from "../middleware/validate";
import { AUTH_MESSAGES } from "../middleware/authMiddleware";
import ConsentLog from "../models/ConsentLog";
import User from "../models/User";
import { changePasswordSchemas, consentSchemas, deleteMeSchemas, mePatchSchemas } from "../schemas/accountSchema";
import { historySince } from "../services/monthService";
import { cutoffAfterWipe, startSession } from "../services/sessionService";
import { AppError } from "../utils/AppError";
import { userDto } from "../utils/dto";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES } from "../utils/messages";
import * as reply from "../utils/response";

const wrongPassword = (path: string) => new AppError(400, MESSAGES.wrongPassword, { code: "wrong_password", issues: [{ path, message: MESSAGES.wrongPassword }] });

/** The signed-in user with the password hash, for the routes that check it. */
const loadUser = async (req: Request) => {
    const user = await User.findById(req.snwUser!.userId);
    if (!user) throw AppError.unauthenticated(AUTH_MESSAGES.signIn);
    return user;
};

export const patchMe = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof mePatchSchemas>;
    const set: Record<string, unknown> = {};
    if (body.name !== undefined) set.name = body.name;
    if (body.timeZone !== undefined) set.timeZone = body.timeZone;
    if (body.useModel !== undefined) set.useModel = body.useModel;
    const user = await User.findByIdAndUpdate(req.snwUser!.userId, { $set: set }, { new: true });
    if (!user) throw AppError.unauthenticated(AUTH_MESSAGES.signIn);
    // A new zone can move the first day, so the reply carries it as GET /me does.
    const data: MeReply = { user: { ...userDto(user), firstDay: await historySince(user._id, user.createdAt, user.timeZone) } };
    reply.ok(res, data, "Saved");
};

export const putConsent = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof consentSchemas>;
    const at = new Date();
    const user = await inTransaction(async (session) => {
        const u = await User.findByIdAndUpdate(req.snwUser!.userId, { $set: { consent: { givenAt: at, noticeVersion: body.noticeVersion, adult: true } } }, { new: true, session });
        if (!u) throw AppError.unauthenticated(AUTH_MESSAGES.signIn);
        await ConsentLog.create([{ userId: u._id, action: "updated", noticeVersion: body.noticeVersion, at }], { session });
        return u;
    });
    const data: ConsentReply = { consent: userDto(user).consent };
    reply.ok(res, data, "Thanks for agreeing");
};

/**
 * Proves ownership with the current password, then signs out every phone (all sessions go and
 * every access token issued so far is refused) and answers a new pair for this one.
 */
export const changePassword = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof changePasswordSchemas>;
    const user = await loadUser(req);
    if (!(await bcrypt.compare(body.currentPassword, user.password))) throw wrongPassword("currentPassword");
    const hash = await bcrypt.hash(body.newPassword, snwSaltRounds());
    const pair: TokenPair = await inTransaction(async (session) => {
        const cutoff = await cutoffAfterWipe(user._id, session);
        await User.updateOne({ _id: user._id }, { $set: { password: hash, tokensValidAfter: cutoff } }, { session });
        // Issued after the cutoff, so this phone's new token survives it.
        return startSession(user._id, { session, loginTime: new Date(cutoff.getTime() + 1) });
    });
    reply.ok(res, pair, "Password changed");
};

// Deactivate the account, as Save n Spend does. Nothing is erased.
//
// The common reason to tap this is "I'm done with this app for now", and months of meals and
// workouts are not recoverable from anywhere else. So the user and everything it owns stay put,
// and signing in again clears `deactivatedAt` and hands it all back (see authController.login).
//
// What does happen at once, in one transaction:
//   - every session goes, so no refresh token can get a new pair.
//   - `deactivatedAt` is stamped, which makes `protect` turn away every request with a token.
//   - `tokensValidAfter` moves to the same time, so no access token issued so far comes back
//     when the account is reopened. The time is read after the sessions are gone (see
//     `cutoffAfterWipe`).
// Needs the password, so a person holding an unlocked phone can't close the account.
export const deleteMe = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof deleteMeSchemas>;
    const user = await loadUser(req);
    if (!(await bcrypt.compare(body.password, user.password))) throw wrongPassword("password");
    await inTransaction(async (session) => {
        const at = await cutoffAfterWipe(user._id, session);
        await User.updateOne({ _id: user._id }, { $set: { deactivatedAt: at, tokensValidAfter: at } }, { session });
    });
    reply.noContent(res);
};
