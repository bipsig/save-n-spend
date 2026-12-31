// Shared types used by both API and Mobile

export type TransactionType = 'expense' | 'income' | 'transfer' | 'positiveAdjustment' | 'negativeAdjustment'
// 'person' is a receivable: its balance is what that person owes the user (negative when
// the user owes them). It is what a split expense transfers the lent portion into.
export type AccountType = 'bank' | 'credit_card' | 'cash' | 'wallet' | 'person' | 'investment'
export type CategoryKind = 'expense' | 'income'
export type BillStatus = 'pending' | 'paid' | 'overdue'
export type BillFrequency = 'monthly' | 'yearly'

// Days before a bill's due date that its reminder fires. A fixed set, so Settings is
// three chips and the reminder job has three cases.
export type BillReminderLead = 1 | 3 | 7

export interface INotificationPrefs {
  enabled: boolean;          // primary switch — off silences every kind below
  billReminderLead: BillReminderLead;
  budgetAlerts: boolean;     // at 80% of a limit, and again when a category goes over
  goalMilestones: boolean;   // at 25 / 50 / 75 / 100% saved
  /**
   * The three digests, each covering the period that just closed. Separate switches
   * because they differ by two orders of magnitude in how often they arrive — 365 a
   * year against 12. Daily and weekly default off, monthly on; see `wantsNotification`.
   */
  dailySummary: boolean;
  weeklySummary: boolean;
  monthlySummary: boolean;
  /** Opt-in monthly nudge to update investment values, on `investmentReminderDay`. */
  investmentReminder: boolean;
  /** Day of month (1–28) the investment-revalue reminder fires. Capped at 28 so it lands
   *  every month regardless of length. */
  investmentReminderDay: number;
  /** 2.9.0: return and warranty reminders. Optional: an older API doesn't send it; absent is on. */
  cover?: boolean;
}

// Account-level preferences: they follow the user across devices, so they live on the
// User document and change through PATCH /users/me. Device-local settings (privacy mode,
// app lock) deliberately are NOT here — they never reach the server.
export interface IUserPrefs {
  defaultAccount?: string | null;  // preselected in Add Transaction and Mark paid
  /**
   * IANA zone name ("Asia/Kolkata") — the answer to every "which day is this in"
   * question the app asks. Stored per account rather than read off the device, so a
   * month means one thing on every screen and in the server's scheduled jobs.
   */
  timeZone: string;
  notifications: INotificationPrefs;
}

export interface IUser {
  _id: string
  name: string
  email: string
  currency: string
  pushToken?: string
  prefs: IUserPrefs
  /** May triage reports (TRIAGE_USER_IDS on the server). Computed on each read, never stored. */
  canTriage?: boolean
  createdAt?: string
  updatedAt?: string
}

/** A session's tokens (gaps row 249): sign-in with `session: true`, `/auth/refresh` and
 *  `/auth/session`. The refresh token rotates on every refresh; send the newest one. */
export interface AuthTokens {
  accessToken: string
  refreshToken: string
  /** Seconds the access token lives. */
  expiresIn: number
}

/** POST /auth/login. Without `session: true` (the 2.9.0 app) only `accessToken`, good for 7
 *  days, and `userData` come back. */
export interface LoginBody {
  email: string
  password: string
  session?: true
}
export type LoginReply = { accessToken: string; userData: { name: string; email: string } } & Partial<Omit<AuthTokens, 'accessToken'>>

/** POST /auth/refresh and POST /auth/logout. */
export interface RefreshBody {
  refreshToken: string
}

/** POST /auth/change-password: a session's phone keeps its refresh token and gets `expiresIn`. */
export type ChangePasswordReply = Pick<AuthTokens, 'accessToken'> & Partial<Pick<AuthTokens, 'expiresIn'>>

export interface IAccount {
  _id: string
  userId: string
  name: string
  type: AccountType
  balance: number        // paise
  startingBalance: number
  icon?: string
  color?: string
  // Present only on investment-type accounts — the grouping key on the Investments hub
  // (SIP / Mutual Fund / FD / …). Free string, not an enum: kinds are a UI preset, so a
  // new one never needs a schema change.
  investmentKind?: string
  // Investments only. When the money already in it at creation started going in, and how —
  // a lump on that date or spread monthly since (a SIP). What the yearly return needs to
  // date the opening amount. Absent until set.
  investedSince?: string | null
  /** The same day as `YYYY-MM-DD`; set on holdings saved from 2.8.9. */
  investedSinceDay?: string | null
  investedHow?: InvestedHow | null
  isArchived: boolean
  // ISO. When the user last reconciled against their bank; absent if never.
  lastSyncedAt?: string | null
  // The user's own position for this account. The list arrives sorted by it, so a client
  // reads the order rather than recomputing it.
  order?: number
  // ISO. Mongoose stamps this on every write, including a transaction's `$inc` to
  // `balance` — so for a person account it doubles as "since when" the current amount
  // owed has stood, with no separate tracking needed.
  updatedAt?: string
}

export interface ICategory {
  _id: string
  userId: string | null  // null = system default
  name: string
  parent: string | null
  kind: CategoryKind
  icon?: string
  color?: string
  isArchived: boolean
  // Position among its siblings only — top-level within a kind, or children under one
  // parent. The list arrives sorted by it.
  order?: number
}

export interface ITransaction {
  _id: string
  userId: string
  type: TransactionType
  amount: number         // paise, always positive
  account: string        // Account._id
  toAccount?: string     // only for transfer
  category: string | null
  title?: string
  note?: string
  location?: string      // UI: where it happened ("Connaught Place")
  receiptUrl?: string    // UI: attached receipt; presence drives the "Receipt" tag
  paymentMode?: 'cash' | 'card' | 'upi' | 'transfer'
  occurredAt: string     // ISO date string on the wire
  // Set on every member of a split: the expense (the user's share) and its sibling
  // transfers (what each person owes). Absent on ordinary transactions.
  splitGroupId?: string | null
  /** Set on every transaction a trip created or settled. */
  tripId?: string | null
  /** Set on the transactions a trip expense generated — edit those through the trip. */
  tripExpenseId?: string | null
  // Set only by an offline-queued create, so the mobile feed can dedupe its synthetic
  // pending row against this same transaction once it lands from the server.
  clientId?: string | null
  /** `"trip"` on a closed trip's one row in a `trips=entries` list: `_id` is "trip-<id>",
   *  `tripId` the trip, `category` "trips", no account, `amount` your share. */
  kind?: 'trip'
  /** Trip rows: the close day (`YYYY-MM-DD`), the trip's emoji and dates. */
  closedOn?: string
  emoji?: string | null
  startDate?: string
  endDate?: string
  /** Trip rows in a search: how many of the trip's own expenses matched. */
  insideMatches?: number
  /** 2.9.0, expenses only: calendar days `YYYY-MM-DD`. */
  returnBy?: string | null
  warrantyUntil?: string | null
  /** 2.9.0: the day it was marked returned. */
  returnedOn?: string | null
  /** 2.9.0: on a returned purchase, its refund; on a refund, the purchase. */
  refundId?: string | null
  refundOf?: string | null
  /** On a bill's payment, the bill and the due day (`YYYY-MM-DD`) it settled (gaps row 44). */
  billId?: string | null
  billDueDay?: string | null
  /** On a balance sync, `'correction'` when a figure was fixed rather than revalued (row 169).
   *  Absent reads as a value update on a holding, a correction anywhere else. */
  adjustmentReason?: 'value' | 'correction' | null
}

/** One purchase on the Warranties & returns list (GET /cover). */
export interface CoverItem {
  focus: { kind: 'return' | 'warranty' | 'returned' | 'returnClosed' | 'warrantyEnded'; day: string; daysLeft: number }
  transaction: Pick<ITransaction, '_id' | 'type' | 'title' | 'amount' | 'account' | 'category' | 'occurredAt' | 'returnBy' | 'warrantyUntil' | 'returnedOn' | 'refundId'>
}

export interface CoverPayload {
  /** Today in the account zone, `YYYY-MM-DD`. */
  today: string
  soon: CoverItem[]
  covered: CoverItem[]
  expired: CoverItem[]
}

/** The built-in Trips category's id on trip rows, slices and filters (not a Category id). */
export const TRIPS_CATEGORY_ID = 'trips'

// One title a user has actually typed before, ranked by how often — the raw material for
// the add-transaction form's autosuggest. `category` is the one it was most recently filed
// under, so a client with no category picked yet can offer it as a side effect of picking
// the title, not just the other way round.
export interface ITitleSuggestion {
  title: string
  type: 'expense' | 'income'
  category: string | null
  count: number
  // The most recent transaction filed under this exact title+category — lets a "repeat
  // this" chip prefill without a second round trip to find one.
  lastAmount: number
  lastTransactionId: string
}

export interface IBudget {
  _id: string
  userId: string
  category: string       // Category._id
  month: string          // 'YYYY-MM'; a repeating budget's first month
  limit: number          // paise cap for the month (spent is computed, not stored)
  repeat?: boolean       // 2.9.0: covers every month from `month` to `endMonth`
  endMonth?: string | null
  updatedAt?: string
}

/** One row of GET /budgets. `kind` and `usualLimit` arrive from the 2.9.0 API. */
export interface IBudgetSummary {
  budget: IBudget
  spent: number
  kind?: 'month' | 'repeating' | 'override'
  usualLimit?: number
}

export interface IBill {
  _id: string
  userId: string
  name: string
  amount: number         // paise
  category: string | null
  account?: string
  /** When set, this bill is a recurring contribution (a SIP): marking it paid moves money
   *  into this investment account as a transfer, not an expense. */
  toInvestment?: string | null
  /** Set (2.8.6 on) when the holding a SIP pays into was archived: shown as paused, not due
   *  or payable until the bill points at another holding. */
  pausedAt?: string | null
  /** Midnight of the due day in the account zone. */
  dueDate: string
  /** The due day, `YYYY-MM-DD` (2.8.9 on). */
  dueDay?: string
  /** The day of the month a recurring bill falls on; a short month clamps the due day only. */
  anchorDay?: number
  /** Nothing to pay or skip until the next period (2.8.9 on). The app offers Pay and Skip only
   *  when this is false. */
  settled?: boolean
  status: BillStatus
  lastPaidAt?: string | null
  recurring?: boolean
  frequency?: BillFrequency
  reminderDays?: number
}

export interface IGoal {
  _id: string
  userId: string
  name: string
  target: number         // paise
  saved: number          // paise, clamped at target
  icon?: string
  color?: string
  /** Midnight of the target day in the account zone. */
  deadline?: string
  /** The target day, `YYYY-MM-DD` (2.8.9 on). */
  deadlineDay?: string | null
  // Already on the wire (Mongoose timestamps) — named here so a pace/ETA projection
  // (saved ÷ months since this) can be computed client-side without a new endpoint.
  createdAt: string
}

// GET /investments — the Investments hub. Each holding is an investment-type account;
// `invested` is the cost basis at average cost (a redemption takes out the same share of the cost
// as of the value), `current` its balance, `gain` the difference: the gain still in it.
// `realisedGain` is what redemptions fetched over their cost. All paise.
export type InvestedHow = 'sip' | 'lump'

/** Why a yearly return is or isn't shown. `tooEarly`: under ~3 months of history, where
 *  annualising is noise. `noStartDate`: there's an opening amount with no date to put it on. */
export type AnnualReturnStatus = 'ok' | 'tooEarly' | 'noStartDate' | 'unavailable'

export interface InvestmentHolding {
  accountId: string
  name: string
  icon?: string
  color?: string
  /** The grouping key on the hub (SIP / Mutual Fund / …); "Other" when unset. */
  kind: string
  invested: number
  current: number
  gain: number
  /** Gain taken out by redemptions (2.9.0 on). 0 when nothing was redeemed. */
  realisedGain: number
  /** ISO of the last value-update (adjustment), or null if never revalued. */
  lastUpdatedAt: string | null
  investedSince: string | null
  investedHow: InvestedHow | null
  /** Money-weighted yearly return (XIRR) as a fraction — 0.124 is 12.4% a year. Null
   *  unless `annualReturnStatus` is 'ok'. */
  annualReturn: number | null
  annualReturnStatus: AnnualReturnStatus
}

export interface InvestmentAllocationSlice {
  kind: string
  current: number
}

export interface InvestmentsPayload {
  holdings: InvestmentHolding[]
  totals: { invested: number; current: number; gain: number; realisedGain: number; annualReturn: number | null; annualReturnStatus: AnnualReturnStatus }
  /** Current value per kind, biggest first — the allocation donut. */
  allocation: InvestmentAllocationSlice[]
  /** This zone-local month so far — the hub's momentum card. `contributed` = money put in
   *  this month; `portfolioChange` = net of this month's value-updates (gains − losses);
   *  `income` = income logged this month, so the hub can show what share of it was invested. */
  thisMonth: { contributed: number; portfolioChange: number; income: number }
}

/** A repeating expense or income spotted in the transaction history. `key` is stable per
 *  kind + normalised title — what a dismissal is stored against. */
export interface RecurringPattern {
  key: string
  kind: 'expense' | 'income'
  /** The most recent title as the user typed it. */
  title: string
  /** Median amount across occurrences, paise. */
  amount: number
  category: string | null
  categoryName: string | null
  /** The account used most often for it. */
  account: string | null
  /** How many months it showed up in, within the lookback window. */
  occurrences: number
  lastAt: string
  /** Last occurrence + 1 month, as an ISO instant. */
  nextExpectedAt: string
  /** Title or category reads like an investment (SIP / MF / ELSS / PPF / NPS). */
  looksLikeSip: boolean
  /** The matching expense transactions (non-split), newest first — for "move the past
   *  payments too" on a SIP. Empty for income. */
  transactionIds: string[]
}

export interface RecurringSuggestionsPayload {
  /** Recurring expenses that aren't a bill yet and haven't been dismissed. */
  expenses: RecurringPattern[]
  /** Recurring income (salary etc.), not dismissed — what the cash-flow calendar expects. */
  income: RecurringPattern[]
}

export type CashFlowItemKind = 'bill' | 'sip' | 'income'

export interface CashFlowItem {
  kind: CashFlowItemKind
  name: string
  /** Positive paise; `kind` gives the direction (income in, bill/sip out). */
  amount: number
  /** Set for bill/sip items. */
  billId?: string
  /** Set for income items — the pattern key, for "not a regular income". */
  patternKey?: string
  /** Income: how many months the estimate is based on. */
  basedOnMonths?: number
  /** A bill already past due, carried onto today. */
  overdue?: boolean
  /** From 2.9.0: false when it lands in or leaves an account cash flow doesn't count (a card,
   *  an investment), so it shows on its day but doesn't move the balance. */
  counted?: boolean
  /** From 2.9.0: an income the user said to expect monthly. */
  expectedIncomeId?: string
  /** From 2.9.0: the account it's paid from or into, when one is set. */
  accountName?: string
}

export interface ExpectedIncome {
  _id: string
  name: string
  amount: number
  /** 1–31; a short month takes its last day. */
  anchorDay: number
  account: string | null
  patternKey: string | null
  createdAt: string
  updatedAt: string
}

/** One of the accounts cash flow starts from. */
export interface CashFlowAccount {
  _id: string
  name: string
  type: AccountType
  balance: number
}

export interface CashFlowLeftOut {
  count: number
  /** As stored: a card owed is negative. */
  balance: number
}

/** The last income seen, offered as "Expect it monthly" when nothing is expected. */
export interface CashFlowLastIncome {
  title: string
  amount: number
  /** Zone-local `YYYY-MM-DD`. */
  date: string
  /** False when a smaller income came in after it. */
  latest: boolean
  /** Its pattern key, for "It's not regular" (POST /recurring/dismiss). */
  key: string
  /** The sheet's prefill: the average of up to the last 3 with the same name. */
  suggestion: { name: string; amount: number; anchorDay: number; account: string | null; basedOn: string[] }
}

export interface CashFlowEveryday {
  regularPerDay: number
  oneOffPerDay: number
  /** Days of spending the figure rests on (at most 90); under 14 it's a first guess. */
  days: number
  from: string | null
  regularCount: number
  oneOffCount: number
  /** Paise: an expense of this or more is a one-off. */
  threshold: number
  biggest: { title: string; amount: number }[]
  /** Whether `dailySpend` includes the one-offs (`?oneOffs=0` leaves them out). */
  oneOffsCounted: boolean
}

export interface CashFlowTotals {
  /** Over the projection, counted items only: startBalance + income − bills − sips − everyday = endBalance. */
  income: number
  bills: number
  sips: number
  everyday: number
  /** The part of `everyday` that is one-offs (0 when they're left out). */
  oneOffs: number
}

export interface CashFlowDay {
  /** Zone-local `YYYY-MM-DD`. */
  date: string
  items: CashFlowItem[]
  /** Projected end-of-day balance of liquid accounts, paise. */
  balance: number
}

export interface CashFlowPayload {
  /** Today's liquid balance (bank + cash + wallet), paise. */
  startBalance: number
  /** Typical non-bill spending per day subtracted from the projection, paise. */
  dailySpend: number
  /** Today through the last day of next month, one entry per day. */
  days: CashFlowDay[]
  lowest: { date: string; balance: number }
  endBalance: number
  // From 2.9.0. Optional: a projection saved on the phone by an older version has none.
  /** The first day that ends below zero; null if none does. */
  firstBelowZero?: { date: string; balance: number } | null
  totals?: CashFlowTotals
  everyday?: CashFlowEveryday
  income?: { expected: (ExpectedIncome & { counted: boolean })[]; lastSeen: CashFlowLastIncome | null }
  accounts?: { counted: CashFlowAccount[]; left: { cards: CashFlowLeftOut; investments: CashFlowLeftOut; people: CashFlowLeftOut } }
}

// Types only in this package — it ships as TypeScript source and every consumer imports it
// with `import type`, so a runtime value here would break the compiled API. The Trips slice
// id ("trips") is therefore defined in each app.

export type TripStatus = 'active' | 'closed'

export interface ITrip {
  _id: string
  name: string
  /** One emoji, shown on the trip's card. */
  emoji: string
  /** Colour token for the card's band. */
  color: string
  /** ISO, zone-local day starts. */
  startDate: string
  endDate: string
  /** Person-account ids of the people on the trip (not you). */
  members: string[]
  /** Paise, or null for no budget. */
  budget: number | null
  status: TripStatus
  closedAt: string | null
  /** `YYYY-MM-DD` in your zone: the day a closed trip counts as one expense in Trips (2.8.6 API
   *  on; absent from older APIs). Null while open. */
  closedOn?: string | null
  createdAt: string
}

/** One person's part of a trip expense. `account` null is you; otherwise a member's person account. */
export interface TripShare {
  account: string | null
  /** Paise. */
  amount: number
}

/** A shared expense as the group sees it — the whole cost, who paid, everyone's share. The
 *  server turns it into ordinary transactions: your share as an expense, and when you paid,
 *  a transfer to each friend for theirs. */
export interface ITripExpense {
  _id: string
  tripId: string
  title: string
  occurredAt: string
  category: string | null
  /** Paise — the whole bill. */
  cost: number
  /** null = you paid, from `paidFrom`; otherwise the member's person account who paid. */
  paidBy: string | null
  /** Your account it came out of, when you paid. */
  paidFrom: string | null
  shares: TripShare[]
  source: 'manual' | 'splitwise'
  createdAt: string
}

/** What a trip adds up to, for your side of it. All paise. */
export interface TripTotals {
  /** Your share — what counts as your spending. */
  myShare: number
  /** What left your own accounts for the group. */
  paid: number
  /** Every expense's full cost. */
  wholeTrip: number
  /** Positive: owed to you overall; negative: you owe. */
  balance: number
}

export interface TripMemberBalance {
  account: string
  name: string
  /** Positive: they owe you; negative: you owe them. Trip-scoped. After a plan is matched,
   *  this is what they will actually pay — `exact` plus `routed`. */
  balance: number
  /** The balance the ledger gives between you and them, before any matching of Splitwise's
   *  simplified debts. */
  exact: number
  /** `balance − exact`: what Splitwise's simplification routed to or away from them. */
  routed: number
}

/** What each person pays you when it differs from the exact split — Splitwise's "simplify
 *  debts" re-routes who pays whom. Typed in by the user; never fetched. */
export interface TripPlan {
  savedAt: string
  /** Expenses were added, removed or changed since it was saved. */
  stale: boolean
  /** Per person, signed: positive = they pay you, negative = you pay them. Anyone not
   *  listed pays nothing. */
  entries: { account: string; amount: number }[]
}

export interface TripListItem extends ITrip {
  totals: TripTotals
  /** Members with a non-zero trip balance. */
  openBalances: number
}

export interface TripsPayload {
  trips: TripListItem[]
  /** Across every trip: your total share, trip count, and what's still open. */
  allTime: { myShare: number; trips: number; open: number; openTrips: number }
  /** Your share per calendar year of each trip's start, newest first. */
  byYear: { year: number; myShare: number; trips: number }[]
}

/** One entry on the trip's timeline: an expense, a settle-up, or a let-go at close. */
export interface TripEntry {
  kind: 'expense' | 'settlement' | 'letGo'
  id: string
  occurredAt: string
  title: string
  category: string | null
  /** Your share for an expense; the amount moved for a settlement or let-go. Paise. */
  amount: number
  /** Expenses only. */
  cost?: number
  paidBy?: string | null
  /** Settlements: the person, and whether money came to you or went from you. */
  person?: string
  direction?: 'received' | 'paid'
  /** Settlements: your account it landed in or left from. */
  account?: string | null
}

export interface TripDetailPayload {
  trip: ITrip
  totals: TripTotals
  members: TripMemberBalance[]
  /** Your share by category, biggest first. `category` null = uncategorised. */
  byCategory: { category: string | null; total: number }[]
  /** Your share per zone-local day of the trip, oldest first. */
  byDay: { date: string; total: number }[]
  /** Everything on the trip, newest first. */
  entries: TripEntry[]
  expenses: ITripExpense[]
  /** Null on a trip nobody has matched to Splitwise. */
  plan: TripPlan | null
}

// What happened, not what it looks like: copy is composed on the server, and the type is
// what the client picks an icon and tint from, and what the preference switches gate on.
export type NotificationType =
  | 'billReminder'      // due within the user's chosen lead time
  | 'billOverdue'       // the due date has passed unpaid
  | 'budgetWarning'     // a category crossed 80% of its limit
  | 'budgetExceeded'    // …and then went over it
  | 'goalMilestone'     // 25 / 50 / 75 / 100% saved
  | 'goalDeadline'      // deadline within a week and still short
  | 'dailySummary'      // yesterday's income and spending
  | 'weeklySummary'     // the week that just ended
  | 'monthlySummary'    // the month that just ended, sent on the 1st
  | 'revalueInvestments' // monthly nudge to update investment values
  | 'recurringFound'     // new recurring payments spotted that aren't bills yet
  | 'returnWindow'       // 2.9.0: a purchase's return window closes in 2 days, or today
  | 'warrantyEnding'     // 2.9.0: a purchase's warranty ends within 30 days
  | 'feedbackUpdate'     // a report the user sent changed status or got a reply

/** Where tapping lands. A screen name, not a URL — a stored path would be a route that
 *  has to keep working forever. */
export interface NotificationLink {
  // 'accounts' is local-only — the on-device owed-money nudge is the sole source of it, so
  // the server never writes this value; see rescheduleLocalNotifications.
  screen: 'bills' | 'budget' | 'goals' | 'insights' | 'accounts' | 'investments' | 'transaction' | 'feedback' | 'triage'
  id?: string
  /** "2026-09": the month a budget alert is about, which can be before the month it was sent. */
  month?: string
}

export interface INotification {
  _id: string
  userId: string
  type: NotificationType
  title: string
  body: string
  link?: NotificationLink
  /** ISO instant the user opened it, or null while unread. */
  readAt: string | null
  createdAt: string
}

// ---- Report a problem (SNS-250) ----------------------------------------------------------------

export type FeedbackKind = 'bug' | 'idea' | 'other'
export type FeedbackStatus = 'received' | 'looking' | 'fixed' | 'wontDo'

/** Which part of the app a report is about: the app's own screen keys (data/menu.ts
 *  `screenTitles`) plus three that aren't screens on the More hub. */
export type FeedbackScreen =
  | 'home' | 'activity' | 'insights' | 'budget' | 'bills' | 'cashFlow' | 'goals' | 'investments'
  | 'trips' | 'cover' | 'reviews' | 'accounts' | 'categories' | 'settings'
  | 'addTransaction' | 'signIn' | 'elsewhere'

/** The device details sent with a report. Each is optional: one the user unticked is absent. */
export interface FeedbackContext {
  appVersion?: string
  build?: string
  os?: string
  model?: string
  timeZone?: string
  /** Only when the phone's zone differs from the account's. */
  deviceTimeZone?: string
  fromScreen?: string
  /** References of the last failed requests, never their bodies. */
  recentRefs?: string[]
  privacyMode?: boolean
  offline?: boolean
}

export interface CreateFeedbackBody {
  kind: FeedbackKind
  title: string
  body?: string
  screen?: FeedbackScreen | null
  context?: FeedbackContext
  /** The user's own earlier report this one adds to ("Add more to this"). */
  followsUp?: string | null
  /** The Ref the crash screen showed. */
  crashRef?: string | null
}

/** A report as its sender sees it. */
export interface IFeedback {
  _id: string
  /** Six characters from the request-reference alphabet: "Ref F7K2QX". */
  ref: string
  kind: FeedbackKind
  title: string
  body: string
  screen: FeedbackScreen | null
  context: FeedbackContext
  followsUp: string | null
  crashRef: string | null
  status: FeedbackStatus
  /** The release that fixed it (or added it, for an idea), when `status` is `fixed`. */
  fixedIn: string | null
  reply: string | null
  repliedAt: string | null
  /** When `status` last changed, or null while it is still `received`. */
  statusChangedAt: string | null
  createdAt: string
}

/** A report as triage sees it: who sent it, and the tracking row it became. */
export interface ITriageFeedback extends IFeedback {
  reporter: { name: string; email: string } | null
  /** The gaps.md row, `SNS-<ticket>`. */
  ticket: number | null
}

export type TriageFilter = 'open' | 'looking' | 'closed' | 'all'

export interface TriageList extends Paginated<ITriageFeedback> {
  /** Reports waiting (Received or Looking at it), for the Open chip. */
  open: number
}

/** PATCH /triage/feedback/:id. `fixed` needs `fixedIn`; `wontDo` needs a reply. */
export interface TriageUpdateBody {
  status?: FeedbackStatus
  fixedIn?: string | null
  reply?: string | null
  ticket?: number | null
}

// The one shape every paged list answers with (2.8.0 on). `page` is 1-based; `total` counts
// every match, not just this page.
export interface Paginated<T> {
  items: T[]
  page: number
  limit: number
  hasNextPage: boolean
  total: number
}

// One request answers both questions the bell asks — list and badge count — so the two
// cannot disagree.
export interface NotificationFeed extends Paginated<INotification> {
  unread: number
}

export interface DashboardSummary {
  month: string,
  income: number,
  /** Every expense this month, trip shares included (the 2.8.1 meaning). */
  expenses: number,
  /** The part of `expenses` that is your trip shares. Everyday spending is
   *  `expenses - tripExpenses`. */
  tripExpenses: number,
  savings: number,
  netWorth: number,
  /** Current total + up to 3 prior complete-month boundaries, oldest first, floored to
   *  actual history — length 1 (current only) for an account younger than one complete
   *  month. Reconstructed server-side; Account.balance has no stored history to read. */
  netWorthTrend: { label: string; total: number }[],
  /** Same window as `netWorthTrend`, but each month's own income/expense rather than a
   *  cumulative net-worth total — feeds the Income/Expenses/Savings tiles' own sparklines,
   *  the same way netWorthTrend feeds the Net Worth tile's. */
  flowTrend: { label: string; income: number; expense: number; tripExpense: number }[],
  currentStreak: number,
  /** The current zone-local Monday-start week, not the month above — a tighter
   *  feedback loop than a figure that barely moves day to day. */
  weekIncome: number,
  weekExpense: number,
  /** The part of `weekExpense` that is your trip shares. */
  weekTripExpense: number,
  /** The single expense that moved this month's total the most. Null on a month
   *  with no expenses at all. */
  biggestExpense: { title: string; amount: number; occurredAt: string } | null,
  /** The same, everyday spending only (trip shares left out). */
  biggestEverydayExpense: { title: string; amount: number; occurredAt: string } | null,
  /** Present only when the request named a `since` — how much happened between that
   *  moment and now. Absent (not zero) when there's nothing to compare against yet.
   *  `spent` includes trips; `tripSpent` is the trip part of it. */
  sinceLastOpened?: { transactions: number; spent: number; tripSpent: number }
  /** Sent when the request names `period` (2.8.6): `income`, `expenses`, `tripExpenses` and
   *  `savings` then cover it; everything else stays on this month or now. */
  period?: HomePeriod
  /** ISO start of the period (All time: the first record's day). */
  periodStart?: string | null
  firstRecordAt?: string | null
  /** The period before, for the change lines. Null for All time, or when records start inside the period. */
  previous?: { income: number; expenses: number; tripExpenses: number; savings: number } | null
  /** Net worth at the period's start, when the history reaches it. */
  netWorthAtStart?: number | null
}

export type HomePeriod = 'month' | 'year' | 'all'

// GET /dashboard/insights — the "For You" carousel's genuinely-new slides. Kept off
// DashboardSummary: these are ranked/omit-shaped and chart-series-shaped, not scalars.
export interface GoalWatchSlice {
  goalName: string
  monthsNeeded: number
  projectedDate: string
  saved: number
  target: number
}

export interface WeekdayHeatmapCell {
  /** "Mon".."Sun", Monday-first to match the rest of the app. */
  day: string
  total: number
  /** 0 when nothing was spent that weekday, else its share of the heaviest weekday, 0-1. */
  intensity: number
}

export interface DashboardPacePoint {
  /** "YYYY-MM-DD" where `current`/`average` overlap a real calendar day this month;
   *  "day-N" for an `average` point past the end of a shorter current month. */
  date: string
  amount: number
}

export interface DashboardPace {
  /** This month's expense total, one point per elapsed day. */
  current: DashboardPacePoint[]
  /** The average of the last `monthsAveraged` complete months, per day-of-month —
   *  may run longer than `current` (a finished month's own length), on purpose. */
  average: DashboardPacePoint[]
  monthsAveraged: number
}

export interface DashboardInsights {
  forYou: {
    /** Null when there's no active goal with a real saving rate to project from. */
    goalWatch: GoalWatchSlice | null
    /** Null before day 5 of the month — too little of it has happened yet to mean anything. */
    noSpendDays: number | null
    /** Null before two full weeks of this month's history — one loud Tuesday isn't a pattern. */
    weekdayHeatmap: WeekdayHeatmapCell[] | null
  }
  /** Null for an account younger than one complete month — nothing to average against. */
  pace: DashboardPace | null
  /** `noSpendDays`, `weekdayHeatmap` and `pace` again, everyday spending only: a day with
   *  only trip spending is a no-spend day. Same nulls as above. */
  everyday: {
    noSpendDays: number | null
    weekdayHeatmap: WeekdayHeatmapCell[] | null
    pace: DashboardPace | null
  }
}

// The five things the health score is made of. Sent individually, not just as the total:
// a single number says nothing about what to fix. The total is their weighted sum.
export type HealthPillarKey = "savings" | "buffer" | "bills" | "budgets" | "goals"

export type HealthBand = "excellent" | "good" | "fair" | "attention" | "risk"

export interface HealthPillar {
  key: HealthPillarKey
  label: string
  /** 0–100, or null when this pillar does not apply to this user yet. */
  score: number | null
  /** Its share of the total, before renormalising over the applicable ones. */
  weight: number
  /** The measured quantity, already formatted: "18%", "2.4 months", "1 of 4 late". */
  value: string
  /** One or two words for the pillar's state — what the dashboard card shows. */
  verdict: string
  /** What to do about it. Present only when the pillar is scoring below par. */
  hint?: string
}

export interface HealthScore {
  /** 0–100, or null when there is not enough history to say anything honest. */
  score: number | null
  band: HealthBand | "unknown"
  /** Human label for the band: "Excellent", "Needs attention", "Not enough data". */
  rating: string
  /** Trailing days of activity the money figures are measured over. */
  windowDays: number
  pillars: HealthPillar[]
  /** The weakest applicable pillar — the one thing worth fixing first. */
  focus?: { key: HealthPillarKey; label: string; hint: string }
  /** Why there is no score. Present only when `score` is null. */
  reason?: string
  /** Same measurement as the buffer pillar's `value` string, as a raw number — null
   *  exactly when that pillar is null (no spending to measure runway against). */
  runwayMonths: number | null
}

export type InsightsPeriod = "day" | "week" | "month" | "year"

// Bucket keys are zone-local CALENDAR keys, not instants: "2026-08-12" for a day bucket,
// "2026-08" for a month one. An instant would need re-interpreting in the user's zone by
// every reader to know which day it named.
export interface InsightsTrendPoint {
  date: string          // 'YYYY-MM-DD' (week/month) or 'YYYY-MM' (year)
  amount: number        // paise, expenses (trips included in the overall trend)
  /** On `InsightsSummary.trend` and `previousTrend` only: the trip part of `amount`. */
  tripAmount?: number
}

export interface InsightsSeriesPoint {
  periodStart: string   // 'YYYY-MM-DD' — the unit's first day
  income: number        // paise
  expense: number       // paise, trip shares included
  tripExpense: number   // paise, the part of `expense` that is trip shares
}

export interface InsightsCategorySlice {
  categoryId: string    // parent id (children rolled in)
  name: string
  total: number         // paise, expenses
  /** Share of everyday spending (trips left out, uncategorised spend counted), 0–100 to one
   *  decimal. With `InsightsSummary.uncategorised.share` these add up to 100.0. Absent on the
   *  Trips slice and on children. */
  share?: number
  /**
   * The sub-categories behind `total`, biggest first, each with its OWN spend — they are
   * already counted in `total`, so summing both levels double-counts. Absent on a slice
   * that is itself a sub-category, and on one whose children had no spend this period.
   *
   * Present so the breakdown can be drilled into without a second request. `total` stays
   * the rolled-up figure it always was, because that is what a budget on this category
   * governs and what the donut has to add up to.
   */
  children?: InsightsCategorySlice[]
  /** A trip under Trips (`trips=entries`): its close day and emoji. */
  closedOn?: string
  emoji?: string
}

/** One category's spend this period against the one before — the period-over-period card. */
export interface InsightsCategoryCompare {
  categoryId: string
  name: string
  current: number       // paise, rolled up
  previous: number      // paise, rolled up, same-length window immediately before
}

export interface InsightsAccountSlice {
  accountId: string
  name: string
  total: number         // paise, expenses
}

// One /insights call; all figures exclude transfers. incomeVsExpense is 6 units
// oldest -> newest (last two = current & previous, for the savings-rate delta).
export interface InsightsSummary {
  period: InsightsPeriod
  timeZone: string                 // the zone every bucket below was cut in
  periodStart: string              // ISO — start of the shown window
  periodEnd: string                // ISO — end of the shown window (exclusive)
  /** Dense and ordered: one entry per bucket, zeros included, and a running window
   *  stops at today rather than trailing into the future. */
  trend: InsightsTrendPoint[]
  /**
   * The same buckets over the period immediately before, and NOT stopped early — that one
   * is finished. Bucket i of each is day i (or month i) of its own period, so the two are
   * compared by index rather than by date: a 28-day February lines up against a 31-day
   * January and simply runs out first.
   */
  previousTrend: InsightsTrendPoint[]
  incomeVsExpense: InsightsSeriesPoint[]
  byCategory: InsightsCategorySlice[]
  /** Everyday spending with no category: in no slice, but counted in the shares' total. */
  uncategorised: UncategorisedSpend
  /** Every category with spend in EITHER window, ordered by the size of the change. */
  categoryCompare: InsightsCategoryCompare[]
  byAccount: InsightsAccountSlice[]
  avgDailySpendCurrent: number     // paise/day
  avgDailySpendPrevious: number    // paise/day, prior period — for the delta
  avgDailyEverydaySpendCurrent: number   // paise/day, trips left out
  avgDailyEverydaySpendPrevious: number  // paise/day, trips left out, prior period
  topCategory: string | null       // biggest category name this period
  txnCount: number                 // non-transfer count, current window
  /** `trips=entries`: everyday income/expense rows plus one per trip closed in the window. */
  entryCount?: number
}

/**
 * One category, one window — what the category detail screen is built from.
 *
 * Every figure is rolled up (the category plus its children), matching what its row in the
 * breakdown said and what a budget on it governs. `children` is the split behind that.
 */
export interface InsightsCategoryDetail {
  categoryId: string
  name: string
  /** Set when this category is itself a sub-category. */
  parentName?: string
  period: InsightsPeriod
  timeZone: string
  periodStart: string             // ISO
  periodEnd: string               // ISO, exclusive
  total: number                   // paise
  previousTotal: number           // paise, the window immediately before
  /** Share of all expenses this window, trips included, 0–100. */
  shareOfSpend: number
  /** Share of everyday spending this window (trips left out), 0–100. */
  shareOfEverydaySpend: number
  txnCount: number
  /** Dense and ordered, same bucketing and same early stop as `InsightsSummary.trend`. */
  trend: InsightsTrendPoint[]
  /** Sub-categories with spend this window, biggest first. Empty for a sub-category. */
  children: InsightsCategorySlice[]
}

// Highlights: ranked, plain-language observations computed by rules on the server, arriving
// fully composed. See docs/insights-engine.md.

export type HighlightSeverity = 'urgent' | 'warning' | 'notice' | 'win'

/** Where tapping a card lands — semantic, so the server never knows route paths. */
export type HighlightScreen = 'budgets' | 'bills' | 'goals' | 'health' | 'activity' | 'investments'

export interface IHighlight {
  ruleId: string
  /** Stable per subject-and-month. What the client dismisses by, so hiding one
   *  budget's warning doesn't hide the same rule's verdict about another. */
  key: string
  severity: HighlightSeverity
  /** One line, number included — already formatted server-side, paise nowhere. */
  title: string
  body: string
  /** Paise at stake; the server's ranking signal. Already applied to the order. */
  materiality: number
  screen?: HighlightScreen
}

export interface HighlightsPayload {
  /** Already ranked and capped by the server; render in order. */
  highlights: IHighlight[]
  generatedAt: string   // ISO
  timeZone: string      // the zone every day-count in the copy was cut in
  /** Present instead of highlights while the account is too new to compare against. */
  warmingUp?: string
}

// GET /highlights/history — the permanent record `HighlightsPayload` above never keeps.
// One row per distinct highlight key, written once at first occurrence, never edited or
// removed — not paired with a dismiss action anywhere, by design.
export interface IHighlightLog extends IHighlight {
  createdAt: string // ISO — when this key was first seen, ever
}

export type HighlightHistoryPage = Paginated<IHighlightLog>

// GET /reviews?period=week|month&offset=N — a recap of one CLOSED period, computed on
// demand rather than stored: correct even if a past transaction is later edited.

export type ReviewPeriod = 'week' | 'month'

export interface ReviewMoment {
  date: string        // ISO
  kind: 'win' | 'warn' | 'neutral'
  text: string         // plain language, money already formatted server-side
}

export interface ReviewCategorySlice {
  categoryId: string
  name: string
  total: number        // paise
  pct: number          // 0-100 whole, share of the sum of every slice (Trips included)
  /** Share of everyday spending, 0–100 to one decimal, over every slice (not just the five
   *  sent) and uncategorised spend. Absent on the Trips slice. With `trips=entries`: share of
   *  all spending, Trips included. */
  share?: number
  /** `trips=entries`, on Trips only: the trips closed in the period (see InsightsCategorySlice). */
  children?: InsightsCategorySlice[]
}

/** Everyday spending filed under no category, and its one-decimal share of everyday spending. */
export interface UncategorisedSpend {
  total: number        // paise
  share: number
}

/** Review: every category after the five sent, as one "Other" row (2.8.8 API on), so the rows
 *  with `uncategorised` add up to 100%. Null when there are five or fewer. */
export interface ReviewOtherSpend {
  total: number        // paise
  /** Same scale as the slices' `share`. */
  share: number
  /** How many categories it holds. */
  count: number
}

/** Only goals with a real logged contribution this period — see GoalContributionLog. */
export interface ReviewGoalContribution {
  goalId: string
  name: string
  contributed: number  // paise
}

export interface ReviewBillSummary {
  /** Bills with a payment in the period, or paid ahead of it for an occurrence due in it. */
  paidCount: number
  /** Bills due in the period. A recurring bill's past occurrence is known from the payment
   *  that settled it (gaps row 44); payments older than that tag count only for one-offs. */
  dueCount: number
  /** Paid after the day that occurrence was due; for a recurring bill, only tagged payments. */
  late: { name: string; daysLate: number }[]
}

/** All paise, all scoped to the reviewed period. `contributed` = money invested,
 *  `portfolioChange` = net of value-updates (gains − losses). */
export interface ReviewInvestments {
  contributed: number
  portfolioChange: number
  biggestGainer: { name: string; amount: number } | null
}

export interface ReviewPayload {
  period: ReviewPeriod
  offset: number
  periodLabel: string   // "August 2026" | "Aug 18 – 24"
  periodStart: string    // ISO
  periodEnd: string       // ISO, exclusive
  verdict: { headline: string; detail: string }
  income: number
  /** Trip shares included; everyday spending is `expenses - tripExpenses`. */
  expenses: number
  tripExpenses: number
  saved: number
  previousIncome: number
  previousExpenses: number
  previousTripExpenses: number
  previousSaved: number
  categories: ReviewCategorySlice[]
  uncategorised: UncategorisedSpend
  /** Absent from APIs before 2.8.8. */
  other?: ReviewOtherSpend | null
  biggestExpense: { title: string; amount: number; occurredAt: string } | null
  /** Dated and sorted; short is expected — only what's real, never padded out. */
  timeline: ReviewMoment[]
  habits: { streakAtEnd: number; activeDays: number; totalDays: number; noSpendDays: number }
  /** Null for a week — no weekly net-worth reconstruction exists, and a week barely
   *  moves it anyway. */
  netWorth: { total: number; previousTotal: number } | null
  goals: ReviewGoalContribution[]
  bills: ReviewBillSummary
  /** Null when the user has no investment accounts at all. */
  investments: ReviewInvestments | null
}

// GET /investments/trend — month-end history derived from records the app already keeps.
export type MonthPoint = {
    /** `YYYY-MM` in the user's zone. */
    month: string;
    label: string;
    value: number;
    /** The cost basis at the month end, at average cost. */
    invested: number;
    /** Gain taken out by redemptions up to the month end (2.9.0 on). Profit so far is
     *  `value − invested + realised`. */
    realised: number;
    /** Someone told the app the value this month (the first month counts: the value typed when
     *  adding it). False means the gain is carried forward. */
    upd: boolean;
    /** Money added net of money taken out this month. */
    contrib: number;
    /** The current month, up to now — not a finished month. */
    partial?: boolean;
};

export type GrowthPoint = {
    month: string;
    label: string;
    /** Change in gain since the previous month. Null for the first month: the opening gain is
     *  not growth, it is where the history starts. */
    growth: number | null;
    /** Growth over the money working that month (last month's value plus what was added). */
    pct: number | null;
    upd: boolean;
    /** For an updated month: how many months the change covers (1 = no gap). 0 otherwise. */
    cover: number;
    opening?: boolean;
};

export type UpdateEntry = { at: string; value: number; change: number };

export type HoldingTrend = {
    id: string;
    name: string;
    icon?: string;
    color?: string;
    startedAt: string;
    lastUpdatedAt: string | null;
    /** Whole months since the value was last given (0 = this month; the day it was added counts). */
    monthsSinceUpdate: number;
    points: MonthPoint[];
    growth: GrowthPoint[];
    /** Newest first. */
    updates: UpdateEntry[];
};

export type PortfolioPoint = MonthPoint & {
    /** How many of the holdings that existed had their value given this month. */
    updated: number;
    existing: number;
    parts: { id: string; value: number }[];
};

export type PortfolioGrowth = GrowthPoint & {
    parts: { id: string; growth: number; upd: boolean; cover: number }[];
};

export type PortfolioTrend = {
    points: PortfolioPoint[];
    growth: PortfolioGrowth[];
    holdings: HoldingTrend[];
};

/** One line of a holding's record, oldest first when listed. `amount` is its effect on the value
 *  (+ money in or value up, − money out or value down); `added` carries the value it started at. */
export type LedgerEntry = {
  at: string;
  holdingId: string;
  holdingName: string;
  kind: 'added' | 'in' | 'out' | 'update';
  amount: number;
  /** The holding's value once this entry was applied. */
  valueAfter: number;
};

// GET /investments/report — everything the exported statement needs, in one read.
export interface InvestmentReport {
  asOf: string;
  holdings: InvestmentHolding[];
  totals: InvestmentsPayload['totals'];
  allocation: InvestmentAllocationSlice[];
  trend: PortfolioTrend;
  ledger: LedgerEntry[];
}


// ---- API errors -----------------------------------------------------------------------------
// The API reads only types from this package at runtime (`import type`): Render runs plain
// `node dist/`, which can't load this .ts file. Values below are for the app; the API mirrors
// them with constants typed `typeof` these, so a change here fails the API's typecheck.

/** Every `code` an API error can carry. Closed: add a code here before the API sends it. */
export type ApiErrorCode =
  | 'invalid_input'       // 400: the body, query or path failed its rules
  | 'invalid_json'        // 400: the body isn't JSON, or isn't sent as JSON
  | 'invalid_reference'   // 400: a body field names something that isn't one of yours
  | 'wrong_password'      // 400: change-password with the wrong current password
  | 'unauthenticated'     // 401: no token, a bad or expired one, or the user is gone or closed
  | 'invalid_credentials' // 401: wrong email or password at sign-in (only under /auth/)
  | 'forbidden'           // 403: this account may not do this (a report from a blocked account)
  | 'not_found'           // 404: the id in the URL is malformed, missing or someone else's
  | 'route_not_found'     // 404: no such route or method
  | 'duplicate'           // 409: a unique value already exists
  | 'conflict'            // 409: the thing's current state doesn't allow this
  | 'idempotency_in_progress' // 409: a request with this Idempotency-Key is still running
  | 'body_too_large'      // 413
  | 'idempotency_mismatch'    // 422: this Idempotency-Key was used with a different body
  | 'rate_limited'        // 429, with Retry-After
  | 'internal'            // 500

export interface ApiIssue {
  /** Dotted path as the client sent it: `amount`, `owedBy.1.amount`, `prefs.timeZone`. */
  path: string
  message: string
}

export interface ApiErrorBody {
  success: false
  statusCode: number
  code: ApiErrorCode
  /** One plain sentence for a person. The 2.6/2.7 apps show only this. */
  message: string
  /** Present for `invalid_input` and `invalid_reference`. */
  issues?: ApiIssue[]
  data: null
  requestId: string | null
}

/** Name lengths shared by the API's `name()` field and the app's forms. 1, not 2: the
 *  2.7.x app sends one-letter names for people, bills, goals and trips. */
export const NAME_MIN = 1
export const NAME_MAX = 60

/** Every collection a backup file carries, in the order restore writes them. The API's
 *  backupSchema mirrors it. The first six are in every backup ever written; a file made before
 *  the others existed leaves them out, and restore then leaves the user's own as they are,
 *  except trips and trip expenses, which it clears. */
export const BACKUP_COLLECTIONS = [
  'accounts', 'categories', 'transactions', 'budgets', 'bills', 'goals',
  'trips', 'tripExpenses', 'goalContributionLogs', 'expectedIncomes', 'recurringDismissals',
] as const
export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number]

// ---- Shared copy -----------------------------------------------------------------------------
// The words of notifications, and `duePhrase`, live in notificationCopy.ts. The API ships a byte
// for byte copy of that file (see its header), and a test there checks the two are the same.

export * from './notificationCopy'

// What's invested at average cost, the API's costBasis.ts byte for byte (see its header).
export * from './costBasis'
