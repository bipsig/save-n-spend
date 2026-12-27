// Decision-sensitive values in one place (plan review 1.7).

/** The notice the app shows at sign-up. A higher number than a user's → 403 consent_update_required until they agree again. */
export const CURRENT_NOTICE_VERSION = 1;

/** JWT audience: a Snack n Sweat token says it is one, and nothing else is accepted. */
export const TOKEN_AUDIENCE = "snack-n-sweat";
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_DAYS = 30;
/** Signed-in phones per user; the oldest session goes when an 11th signs in. */
export const MAX_SESSIONS = 10;
/** Rotated refresh tokens remembered per session for reuse detection. */
export const RETIRED_TOKENS_KEPT = 20;
