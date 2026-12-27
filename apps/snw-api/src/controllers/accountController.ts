import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import type { ConsentReply, EraseReply, MeReply, TokenPair } from "../contract";
import { snwSaltRounds } from "../config/env";
import type { Valid } from "../middleware/validate";
import { AUTH_MESSAGES } from "../middleware/authMiddleware";
import ConsentLog from "../models/ConsentLog";
import Session from "../models/Session";
import User from "../models/User";
import { changePasswordSchemas, consentSchemas, eraseSchemas, mePatchSchemas } from "../schemas/accountSchema";
import { eraseUser } from "../services/eraseService";
import { startSession } from "../services/sessionService";
import { AppError } from "../utils/AppError";
import { userDto } from "../utils/dto";
import { inTransaction } from "../utils/inTransaction";
import * as reply from "../utils/response";

const WRONG_PASSWORD = "That password isn't right";
const wrongPassword = (path: string) => new AppError(400, WRONG_PASSWORD, { code: "wrong_password", issues: [{ path, message: WRONG_PASSWORD }] });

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
    const data: MeReply = { user: userDto(user) };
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
    const cutoff = new Date();
    const pair: TokenPair = await inTransaction(async (session) => {
        await User.updateOne({ _id: user._id }, { $set: { password: hash, tokensValidAfter: cutoff } }, { session });
        await Session.deleteMany({ userId: user._id }, { session });
        // Issued after the cutoff, so this phone's new token survives it.
        return startSession(user._id, { session, loginTime: new Date(cutoff.getTime() + 1) });
    });
    reply.ok(res, pair, "Password changed");
};

/** DELETE /me: withdraw consent, delete the account, erase its data. Needs the password. */
export const deleteMe = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof eraseSchemas>;
    const user = await loadUser(req);
    if (!(await bcrypt.compare(body.password, user.password))) throw wrongPassword("password");
    const data: EraseReply = await eraseUser(user._id);
    reply.ok(res, data, "Account deleted and your data erased");
};
