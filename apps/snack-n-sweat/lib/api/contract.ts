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

// ── Report a problem, My reports, Triage (M3 batch 3, SNW-49) ─────────────────────────────
// snw-api declares the same shapes in schemas/feedbackSchema.ts and services/feedbackService.ts.
// shortcut: here and not in @snack-n-sweat/types, as the diagnostics shapes are, until a batch
// may change packages/; move them together with the `forbidden` code below.

/** 403 on POST /feedback for an account on SNW_FEEDBACK_BLOCKED_USER_IDS. */
export type ForbiddenCode = 'forbidden'

export type FeedbackKind = 'bug' | 'idea' | 'other'
export type FeedbackStatus = 'received' | 'looking' | 'fixed' | 'wontDo'
export type FeedbackScreen =
  | 'today' | 'food' | 'progress' | 'more' | 'addMeal' | 'dishPicker' | 'workout' | 'weight' | 'goals' | 'account' | 'signIn' | 'elsewhere'

/** What goes with a report: only the items the user left ticked. Never a figure, a food or the phone's name. */
export type FeedbackContext = {
  appVersion?: string
  build?: string
  os?: string
  model?: string
  timeZone?: string
  deviceTimeZone?: string
  /** The route pattern the form was opened from (`/today`), never a path with values. */
  fromScreen?: string
  /** Up to 3 Refs of recent failed calls (a bug only). */
  recentRefs?: string[]
  privacyMode?: boolean
  offline?: boolean
}

/** POST /feedback (I) → 201 Report. */
export type CreateReportBody = {
  kind: FeedbackKind
  title: string
  body?: string
  screen?: FeedbackScreen
  context?: FeedbackContext
  followsUp?: string
  crashRef?: string
}

/** A report as its sender sees it (GET /feedback, GET /feedback/:id). */
export type Report = {
  _id: string
  ref: string
  kind: FeedbackKind
  title: string
  body: string
  screen: FeedbackScreen | null
  context: FeedbackContext
  followsUp: string | null
  crashRef: string | null
  status: FeedbackStatus
  fixedIn: string | null
  reply: string | null
  repliedAt: string | null
  statusChangedAt: string | null
  createdAt: string
}

export type TriageFilter = 'open' | 'looking' | 'closed' | 'all'

/** A report as Triage sees it: who sent it (first name only, and whether the account is closed) and its ticket. */
export type TriageReport = Report & { reporter: { firstName: string | null; closed: boolean } | null; ticket: number | null }

/** GET /triage/feedback: a page, and how many reports wait in all. */
export type TriageList = { items: TriageReport[]; page: number; limit: number; hasNextPage: boolean; total: number; open: number }

/** PATCH /triage/feedback/:id. */
export type TriageUpdateBody = { status?: FeedbackStatus; fixedIn?: string | null; reply?: string | null; ticket?: number | null }

/** GET /me and POST /auth/login also say whether this account may triage (SNW_TRIAGE_USER_IDS). */
export type TriageFlag = { canTriage?: boolean }
