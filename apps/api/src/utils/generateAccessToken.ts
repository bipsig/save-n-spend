import jwt from "jsonwebtoken"
import { IUser } from "../models/User";
import { ACCESS_TOKEN_TTL_SECONDS, LEGACY_TOKEN_TTL_SECONDS } from "../constants";

type Options = {
  /** The session this token belongs to: it then lives an hour instead of 7 days. */
  sid?: string;
  /** Signed as `loginTime`; protect compares it with `tokensValidAfter`. */
  loginTime?: Date;
};

export const generateAccessToken = (user: Pick<IUser, "_id" | "name" | "email">, { sid, loginTime = new Date() }: Options = {}): string => {
  const payload = {
    userId: user._id,
    name: user.name,
    email: user.email,
    loginTime: loginTime.toISOString(),
    ...(sid ? { sid } : {}),
  };

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not defined");
  }

  return jwt.sign(payload, secret, { expiresIn: sid ? ACCESS_TOKEN_TTL_SECONDS : LEGACY_TOKEN_TTL_SECONDS });
}
