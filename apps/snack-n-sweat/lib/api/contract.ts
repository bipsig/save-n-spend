// Wire shapes for the diagnostics routes (M3 batch 1). The rest of the contract is
// @snack-n-sweat/types; snw-api declares the same shapes in schemas/diagnosticsSchema.ts.

/** POST /diagnostics/client-errors: an error the app hit, sent without waiting for an answer. */
export type ClientErrorBody = {
  /** Scrubbed on the phone: quoted runs replaced, cut at 300 characters. */
  message: string
  stack?: string
  /** The route pattern (`/food-entry`, `/whats-new/[version]`), never a path with values. */
  screen?: string
  /** The Ref the crash screen shows. */
  requestId?: string
  appVersion?: string
}

/** GET /diagnostics/requests: one of the caller's own last 50 rows, newest first. */
export type ServerLogRow = {
  requestId: string | null
  source: 'api' | 'app'
  /** `GET /snw/api/v1/meals` for an API row; the screen pattern for an app row. */
  route: string
  status: number | null
  durationMs: number | null
  message: string | null
  appVersion: string | null
  createdAt: string
}
