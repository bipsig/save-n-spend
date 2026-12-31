import type { ExerciseMeasure, ExerciseSet, NutrientMiss, Nutrients, TargetKinds } from '@snack-n-sweat/types'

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

/** GET /me from batch 5 on (SNW-59): whether the account has one of each yet. snw-api declares
 *  the same shape in services/firstStepsService.ts. Absent from an older server. */
export type FirstSteps = { meal: boolean; workout: boolean; weight: boolean; usualMeal: boolean }
export type FirstStepsFlag = { firstSteps?: FirstSteps }

// ── Data: restore and the PDF report (M3 batch 4, SNW-56, SNW-60) ─────────────────────────
// snw-api declares the same shapes in schemas/restoreSchema.ts and services/reportService.ts.
// shortcut: here and not in @snack-n-sweat/types, as above, until a batch may change packages/.

/** The top of GET /export's JSON file from batch 4 on. Additive: a 0.1.x file has neither, and
 *  an old reader of the file ignores both. */
export type ExportFileHeader = { app: 'snack-n-sweat'; version: 1 }

/** What one restore counts, per kind of entry. */
export type RestoreCounts = {
  meals: number
  workouts: number
  weights: number
  /** Days of water. */
  water: number
  usualMeals: number
  myFoods: number
}

/** POST /restore (I) with a JSON export as the body → 200 RestoreReply. Adds what the account
 *  lacks and never changes what it has: meals and workouts by clientId, weights and water by day,
 *  usual meals by name, your figures by key, goals only when none was ever set, nutrient targets
 *  only when the account has none (`nutrientTargets` is absent from a server before them).
 *  `nameClashes` (SNW-127, absent from a server before it): the file's own exercises not made
 *  because the account uses the name under another key; their workouts keep their saved names. */
export type RestoreReply = { added: RestoreCounts & { goals: boolean; nutrientTargets?: boolean }; skipped: RestoreCounts; nameClashes?: number }

/** One day of GET /export/report. Null where the day has nothing to show. */
export type ReportDay = {
  day: string
  eatenKcal: number
  /** The sum of the day's burned estimates; null when no workout that day has one. */
  burnedKcal: number | null
  workouts: number
  waterGlasses: number | null
  /** The weight entered that day, not the latest before it. */
  weightG: number | null
  /** SNW-67: the day's nutrients as GET /nutrients/days gives them; null with no meal that day.
   *  Absent from a server before them. */
  nutrients?: { n: Nutrients; miss: NutrientMiss } | null
}

/** A meal in the report's optional list. */
export type ReportMeal = {
  day: string
  eatenAt: string
  slot: 'breakfast' | 'lunch' | 'dinner' | 'snack'
  text: string | null
  kcal: number
  items: { name: string; qty: number; unit: string; kcal: number }[]
}

/** GET /export/report?from&to&meals=0|1 (at most 366 days) → 200 HealthReport. Every day of the
 *  range, oldest first, in the account's zone; the goals as they are now. Never from the cache. */
export type HealthReport = {
  range: { from: string; to: string }
  goals: { kcalTarget: number | null; workoutsPerWeek: number | null; targetWeightG: number | null; waterGlasses: number | null }
  /** Days in a row with a meal, ending `to` (or the day before), as GET /day counts it. */
  streakDays: number
  days: ReportDay[]
  /** SNW-67: the user's daily nutrient targets. Absent from a server before them. */
  nutrientTargets?: Nutrients
  /** SNW-113: a kind for every key in `nutrientTargets`. Absent from a server before it. */
  nutrientTargetKinds?: TargetKinds
  /** Only with `meals=1`. */
  meals?: ReportMeal[]
  /** Only with `exercises=1` (SNW-120): GET /exercises/stats's rows over the range, most sessions first. */
  exercises?: ReportExercise[]
}

/** A row of the PDF's Exercises table. `sets` counts every set; `volume` is in the measure's
 *  unit (rep·grams, reps, seconds), with added-weight sets left out as in the best. */
export type ReportExercise = { key: string; name: string; measure: ExerciseMeasure; sessions: number; sets: number; best: ExerciseSet | null; volume: number }

/** GET /export/report/size?from&to → 200 ReportSize: each day with a meal, newest first, and the
 *  characters of each meal's item line as the PDF prints it; and the Exercises table's rows
 *  (absent from a server before SNW-120 batch 6). Counts only; the read allowance. */
export type ReportSize = { days: { day: string; itemChars: number[] }[]; exercises?: number }
