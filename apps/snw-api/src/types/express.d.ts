export {};

declare global {
  namespace Express {
    interface Request {
      /** Set by `protect`. Its own name, so it never meets a Save n Spend `req.user` in the shared process. */
      snwUser?: { userId: string; loginTime: string; noticeVersion: number };
      /** Set by middleware/validate. Cast with its `Valid<typeof schemas>`. */
      valid?: { params?: unknown; query?: unknown; body?: unknown };
    }
  }
}
