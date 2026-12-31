export {};

declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string;
        name: string;
        email: string;
        loginTime: string;
        /** The refresh session the token belongs to; protect refuses a token without one. */
        sid?: string;
      };
      /** The signed-in user's prefs as protect read them. Read through utils/userZone. */
      prefs?: Partial<import("../models/User").IUser["prefs"]>;
      /** Set by middleware/validate. Cast with its `Valid<typeof schemas>`. */
      valid?: { params?: unknown; query?: unknown; body?: unknown };
    }
  }
}
