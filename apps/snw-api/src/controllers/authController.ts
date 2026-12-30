import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import type { AuthReply, MeReply } from "@snack-n-sweat/types";
import { snwSaltRounds } from "../config/env";
import { CURRENT_NOTICE_VERSION } from "../constants";
import { canTriage } from "../middleware/userLists";
import type { Valid } from "../middleware/validate";
import { AUTH_MESSAGES } from "../middleware/authMiddleware";
import ConsentLog from "../models/ConsentLog";
import User from "../models/User";
import { loginSchemas, logoutSchemas, refreshSchemas, registerSchemas } from "../schemas/authSchema";
import { firstStepsOf, type FirstSteps } from "../services/firstStepsService";
import { historySince } from "../services/monthService";
import { endSession, rotateSession, startSession } from "../services/sessionService";
import { AppError } from "../utils/AppError";
import { userDto } from "../utils/dto";
import { inTransaction } from "../utils/inTransaction";
import { MESSAGES } from "../utils/messages";
import * as reply from "../utils/response";

const emailTaken = () => new AppError(409, MESSAGES.emailTaken, { code: "duplicate" });
const wrongCredentials = () => new AppError(401, MESSAGES.wrongCredentials, { code: "invalid_credentials" });

/** Compared against when the email is unknown, so a miss takes as long as a wrong password. */
let dummyHash: string | undefined;
const dummy = async () => (dummyHash ??= await bcrypt.hash("not-a-password", snwSaltRounds()));

export const register = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof registerSchemas>;
    if (await User.exists({ email: body.email })) throw emailTaken();
    const password = await bcrypt.hash(body.password, snwSaltRounds());
    const now = new Date();

    let out: { user: Awaited<ReturnType<typeof User.create>>[number]; pair: Awaited<ReturnType<typeof startSession>> };
    try {
        out = await inTransaction(async (session) => {
            const [user] = await User.create([{
                email: body.email, password, name: body.name ?? null, timeZone: body.timeZone,
                consent: { givenAt: now, noticeVersion: body.consent.noticeVersion, adult: true },
            }], { session });
            await ConsentLog.create([{ userId: user._id, action: "given", noticeVersion: body.consent.noticeVersion, at: now }], { session });
            const pair = await startSession(user._id, { session });
            return { user, pair };
        });
    }
    catch (err) {
        // Two sign-ups with one email at once: the unique index stops the second.
        if ((err as { code?: number }).code === 11000) throw emailTaken();
        throw err;
    }
    const data: AuthReply = { user: userDto(out.user), ...out.pair, consentCurrent: true };
    reply.created(res, data, "Account created");
};

export const login = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof loginSchemas>;
    const user = await User.findOne({ email: body.email });
    const match = await bcrypt.compare(body.password, user?.password ?? (await dummy()));
    if (!user || !match) throw wrongCredentials();
    // Signing in IS the undo for a deleted account (see accountController.deleteMe): the right
    // email and password are proof enough that the person coming back is the one who left.
    // Cleared before the tokens are issued, so the account is live by the app's first call.
    if (user.deactivatedAt) {
        user.deactivatedAt = null;
        await user.save();
    }
    const pair = await startSession(user._id);
    // canTriage: from SNW_TRIAGE_USER_IDS on every read, never stored (More's Triage row).
    const data: AuthReply & { canTriage: boolean } = { user: userDto(user), ...pair, consentCurrent: user.consent.noticeVersion >= CURRENT_NOTICE_VERSION, canTriage: canTriage(String(user._id)) };
    reply.ok(res, data, "Signed in");
};

export const refresh = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof refreshSchemas>;
    const result = await rotateSession(body.refreshToken);
    if (!result.ok) throw AppError.unauthenticated(AUTH_MESSAGES.sessionEnded);
    reply.ok(res, result.pair);
};

export const logout = async (req: Request, res: Response): Promise<void> => {
    const { body } = req.valid as Valid<typeof logoutSchemas>;
    await endSession(body.refreshToken);
    reply.noContent(res);
};

export const getMe = async (req: Request, res: Response): Promise<void> => {
    const user = await User.findById(req.snwUser!.userId);
    if (!user) throw AppError.unauthenticated(AUTH_MESSAGES.signIn);
    const data: MeReply & { canTriage: boolean; firstSteps: FirstSteps } = {
        user: { ...userDto(user), firstDay: await historySince(user._id, user.createdAt, user.timeZone) },
        canTriage: canTriage(String(user._id)),
        firstSteps: await firstStepsOf(String(user._id)),
    };
    reply.ok(res, data);
};
