import { Request, Response } from 'express';
import bcrypt from "bcryptjs";
import User from '../models/User';
import { AppError } from '../utils/AppError';
import * as reply from '../utils/response';
import type { Valid } from '../middleware/validate';
import { AUTH_MESSAGES } from '../middleware/authMiddleware';
import type { ChangePasswordReply, LoginReply } from '@save-n-spend/types';
import { changePasswordSchemas, loginSchemas, logoutSchemas, refreshSchemas, registerSchemas } from '../schemas/authSchema';
import { accessFor, endSession, restartMove, rotateSession, startSession, wipeSessions } from '../services/sessionService';
import { generateAccessToken } from '../utils/generateAccessToken';
import { MESSAGES } from '../utils/messages';
import { inTransaction } from '../utils/inTransaction';
import { toDTO } from '../utils/dto';
import Account from '../models/Account';
import { defaultCategories } from '../data/defaultCategories';
import Category from '../models/Category';
import { canTriage } from '../middleware/userLists';

const EMAIL_TAKEN = "An account with this email already exists. Sign in instead";
const WRONG_CREDENTIALS = "That email and password don't match";

const emailTaken = () => new AppError(409, EMAIL_TAKEN, { code: "duplicate" });
const wrongCredentials = () => new AppError(401, WRONG_CREDENTIALS, { code: "invalid_credentials" });
// The token was fine a moment ago (protect let it through) but its user is gone.
const signInAgain = () => new AppError(401, AUTH_MESSAGES.signIn, { code: "unauthenticated" });

const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

export const register = async (req: Request, res: Response): Promise<void> => {
  const { body: { name, email, password, timeZone } } = req.valid as Valid<typeof registerSchemas>;

  const existingUser = await User.findOne({
    email
  });

  if (existingUser) {
    throw emailTaken();
  }

  const saltRounds: number = Number(process.env.SALT_ROUNDS) || 12;
  const hashedPassword: string = await bcrypt.hash(password, saltRounds);

  let createdUser;
  try {
    createdUser = await inTransaction(async (session) => {
      // Transaction 1: Initial Registration of User
      const [newUser] = await User.create([{
        name,
        email,
        password: hashedPassword,
        authProvider: "local",
        // Left to the schema default rather than written as undefined — Mongoose
        // treats an explicit undefined as "no default" for nested paths.
        ...(timeZone ? { prefs: { timeZone } } : {})
      }], { session });

      // Transaction 2: Default Account Creation
      const [newAccount] = await Account.create([{
        userId: newUser._id,
        name: "Cash",
        type: "cash",
        balance: 0,
        startingBalance: 0
      }], { session });

      // Transaction 3: Categories Seeding
      //
      // Parent first: a child needs its parent's `_id`, which is why this is sequential
      // rather than a bulk insert. Children inherit their parent's `kind` — an income
      // child under an expense parent would fold earnings into a spending total.
      for (const category of defaultCategories) {
        const [parent] = await Category.create([{
          userId: newUser._id,
          name: category.name,
          parent: null,
          kind: category.kind,
          icon: category.icon,
          color: category.color
        }], { session });

        for (const child of category.children ?? []) {
          await Category.create([{
            userId: newUser._id,
            name: child.name,
            parent: parent._id,
            kind: category.kind,
            icon: child.icon,
            color: child.color
          }], { session });
        }
      }

      // Transaction 4: Setting Default Account
      newUser.prefs.defaultAccount = newAccount._id;
      return newUser.save({ session });
    });
  }
  catch (err) {
    // Two sign-ups with the same email at once: the unique index stops the second.
    if (isDuplicateKey(err)) throw emailTaken();
    throw err;
  }

  // The user as before, plus the same token sign-in gives (gaps row 132), so a client can skip
  // the second request. The apps up to 2.8.8 ignore this body and sign in from Welcome.
  reply.created(res, { ...toDTO(createdUser), accessToken: generateAccessToken(createdUser) }, 'User registered');
}

export const login = async (req: Request, res: Response): Promise<void> => {
  const { body: { email, password, session } } = req.valid as Valid<typeof loginSchemas>;

  const user = await User.findOne({
    email
  });

  if (!user || !user.password) {
    throw wrongCredentials();
  }

  const isMatch = await bcrypt.compare(password, user.password);

  if (!isMatch) {
    throw wrongCredentials();
  }

  // Signing in IS the undo for a deleted account (see userController.deleteMe): correct
  // credentials are proof enough that the person coming back is the person who left.
  // Cleared before the token is issued, so the account is live by the app's first
  // authenticated call.
  if (user.deactivatedAt) {
    user.deactivatedAt = null;
    await user.save();
  }

  const userData = { name: user.name, email: user.email };
  const responseData: LoginReply = session
    ? { ...(await startSession(user)), userData }
    : { accessToken: generateAccessToken(user), userData };

  reply.ok(res, responseData, "User signed in");
}

export const refresh = async (req: Request, res: Response): Promise<void> => {
  const { body: { refreshToken } } = req.valid as Valid<typeof refreshSchemas>;
  const result = await rotateSession(refreshToken);
  if (!result.ok) throw new AppError(401, AUTH_MESSAGES.sessionEnded, { code: "unauthenticated" });
  reply.ok(res, result.tokens, "Session renewed");
}

// 200 for any token: an unknown or spent one has no session left to end.
export const logout = async (req: Request, res: Response): Promise<void> => {
  const { body: { refreshToken } } = req.valid as Valid<typeof logoutSchemas>;
  await endSession(refreshToken);
  reply.noContent(res, "Signed out");
}

// For a phone updated from 2.9.0, so the update doesn't sign it out when its 7-day token ends.
// One session per 7-day token: repeating it would pile up sessions and, past MAX_SESSIONS, evict
// the owner's phones. A repeat before that session's first refresh is a phone whose reply was
// lost, so it gets that session again with new tokens, up to 20 times; after the first refresh
// it is a 409.
// The refresh token a restart replaces is kept as dead: that phone never got it, so whoever
// sends it also holds the 7-day token (a copy that displaced the owner, or the owner displaced
// by a copy), and the refresh is a replay that ends the session and cuts the 7-day token.
// shortcut: the mark lives on the session it made, so once that session ends (sign out, 30 idle
// days, evicted) the same token can move again. Keep moved tokens on the user if that matters.
// shortcut: a restart kills the unreceived refresh token, but its access token lives out its hour
// (protect doesn't look up sessions). Stamp a per-session cutoff if that matters.
export const startSessionFromToken = async (req: Request, res: Response): Promise<void> => {
  const alreadyRenews = () => new AppError(409, MESSAGES.alreadyRenews, { code: "conflict" });
  const movedFrom = req.user?.loginTime;
  if (req.user?.sid || !movedFrom) throw alreadyRenews();
  const user = await User.findById(req.user?.userId).select("name email");
  if (!user) throw signInAgain();
  try {
    const tokens = await restartMove(user, movedFrom) ?? await startSession(user, { movedFrom });
    reply.ok(res, tokens, "Session started");
  }
  catch (err) {
    // Its session was refreshed already, or a move running alongside this one made it first.
    if (isDuplicateKey(err)) throw alreadyRenews();
    throw err;
  }
}

// A closed account never gets here: `protect` turns it away on every route, this one
// included, which is what lands it back at login, where reactivation starts.
export const me = async (req: Request, res: Response): Promise<void> => {
  const user = await User.findById(req.user?.userId);

  if (!user) {
    throw signInAgain();
  }

  reply.ok(res, { ...toDTO(user), canTriage: canTriage(String(user._id)) }, "User fetched");
}

export const changePassword = async (req: Request, res: Response): Promise<void> => {
  const { body: { currentPassword, newPassword } } = req.valid as Valid<typeof changePasswordSchemas>;

  const user = await User.findById(req.user?.userId);

  if (!user) {
    throw signInAgain();
  }

  if (!user.password) {
    throw AppError.badRequest("This account signs in with Google, so there is no password to change");
  }

  const isMatch = await bcrypt.compare(currentPassword, user.password);

  // 400, not 401: the session is fine, only the password typed into the form is wrong.
  if (!isMatch) {
    throw new AppError(400, "Your current password isn't right", { code: "wrong_password" });
  }

  if (currentPassword === newPassword) {
    throw AppError.badRequest("Choose a password different from your current one");
  }

  const saltRounds: number = Number(process.env.SALT_ROUNDS) || 12;
  user.password = await bcrypt.hash(newPassword, saltRounds);

  // Every other login ends (gaps row 42), refresh sessions included. This phone keeps its
  // session: it gets a fresh token (2.8.6 stores it), and the token it sent stays valid too,
  // since 2.8.5 ignores the reply.
  const sid = req.user?.sid;
  const cutoff = await wipeSessions(user._id, { except: sid });
  user.tokensValidAfter = cutoff;
  user.tokenKept = req.user?.loginTime ?? null;
  await user.save();

  const data: ChangePasswordReply = sid ? accessFor(user, sid, cutoff) : { accessToken: generateAccessToken(user, { loginTime: cutoff }) };
  reply.ok(res, data, "Password changed");
}
