import { createHash, randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import { snwJwtSecret } from "../config/env";
import { ACCESS_TOKEN_TTL_SECONDS, TOKEN_AUDIENCE } from "../constants";

// Access token: HS256 with SNW_JWT_SECRET, `aud: "snack-n-sweat"`, `sub` = the user id, `loginTime`
// to the millisecond (revocation compares it with `tokensValidAfter`), 1 hour.
// Refresh token: 32 random bytes, base64url; only its SHA-256 is stored.

export type AccessClaims = { sub: string; loginTime: string; aud: string };

export const signAccessToken = (userId: string, loginTime: Date = new Date()): string =>
    jwt.sign({ loginTime: loginTime.toISOString() }, snwJwtSecret(), {
        algorithm: "HS256",
        audience: TOKEN_AUDIENCE,
        subject: userId,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    });

/** The claims of a valid Snack n Sweat access token, or null for anything else (wrong secret,
 *  audience or algorithm, expired, malformed, or a Save n Spend token). */
export const verifyAccessToken = (token: string): AccessClaims | null => {
    try {
        const claims = jwt.verify(token, snwJwtSecret(), { algorithms: ["HS256"], audience: TOKEN_AUDIENCE }) as Partial<AccessClaims>;
        if (typeof claims.sub !== "string" || typeof claims.loginTime !== "string" || Number.isNaN(Date.parse(claims.loginTime))) return null;
        return claims as AccessClaims;
    }
    catch {
        return null;
    }
};

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export const newRefreshToken = (): { token: string; hash: string } => {
    const token = randomBytes(32).toString("base64url");
    return { token, hash: hashToken(token) };
};
