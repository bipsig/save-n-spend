export {};

declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string;
        name: string;
        email: string;
        loginTime: string;
        /** The refresh session the token belongs to; absent on a 7-day token. */
        sid?: string;
      };
      /** Set by middleware/validate. Cast with its `Valid<typeof schemas>`. */
      valid?: { params?: unknown; query?: unknown; body?: unknown };
    }
  }
}
