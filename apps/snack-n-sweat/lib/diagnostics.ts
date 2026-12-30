// Turns log rows, the phone's and the server's, into what Diagnostics shows: plain-words labels
// ("Couldn't save a meal"), today's summary, the filters. Pure, so the screen stays layout only.
import type { ServerLogRow } from '@/lib/api/contract'
import { todayIn } from '@/lib/days'
import type { RequestLogEntry } from '@/store/requestLog'

export type DiagRow = {
  requestId: string | null
  source: 'api' | 'app'
  method: string | null
  /** Pattern without the `/snw/api/v1` prefix (`/meals/:id`); for an app row, the screen. */
  route: string
  /** 0 when nothing came back; null on an app row. */
  status: number | null
  durationMs: number | null
  message: string | null
  /** ISO. */
  at: string
}

export type LogKind = 'ok' | 'rejected' | 'failed' | 'noReply' | 'appError'

/** Over this a call counts as slow. A cold start is about 50 s; a normal call is well under one. */
export const SLOW_MS = 1000
/** A slowest call over this is the server waking up. */
const WAKING_MS = 20_000

export const fromPhone = (e: RequestLogEntry): DiagRow => ({
  requestId: e.requestId, source: 'api', method: e.method, route: e.route, status: e.status, durationMs: e.durationMs, message: e.message ?? null, at: e.at,
})

/** The server logs `GET /snw/api/v1/meals`; the phone knows `/meals`. One shape for both. */
export const fromServer = (r: ServerLogRow): DiagRow => {
  const base = { requestId: r.requestId, status: r.status, durationMs: r.durationMs, message: r.message, at: r.createdAt }
  if (r.source === 'app') return { ...base, source: 'app', method: null, route: r.route }
  const [method, path = ''] = r.route.split(' ')
  return { ...base, source: 'api', method, route: path.replace(/^(\/snw)?\/api\/v1/, '') || '/' }
}

export const kindOf = (row: DiagRow): LogKind => {
  if (row.source === 'app') return 'appError'
  if (row.status === 0) return 'noReply'
  if ((row.status ?? 0) >= 500) return 'failed'
  if ((row.status ?? 0) >= 400) return 'rejected'
  return 'ok'
}

export const isFailure = (row: DiagRow): boolean => kindOf(row) !== 'ok'

/** A call that didn't succeed. An app error isn't a call and has its own filter, so the Failed
 *  tile and the Failed chip both count these and agree on any one day. */
export const isFailedCall = (row: DiagRow): boolean => row.source === 'api' && isFailure(row)

// Each area of snw-api, as [many, one].
const NOUNS: Record<string, [string, string]> = {
  meals: ['meals', 'a meal'],
  'usual-meals': ['usual meals', 'a usual meal'],
  'my-foods': ['your figures', 'your figure'],
  workouts: ['workouts', 'a workout'],
  weights: ['weights', 'your weight'],
  water: ['water', 'water'],
  goals: ['your goals', 'your goals'],
  'nutrient-targets': ['your nutrient targets', 'your nutrient targets'],
  day: ['Today', 'Today'],
  foods: ['the food table', 'the food table'],
  nutrients: ['nutrients', 'nutrients'],
  activities: ['the activity table', 'the activity table'],
  exercises: ['the exercise list', 'the exercise list'],
  'my-exercises': ['your exercises', 'your exercise'],
  routines: ['your routines', 'a routine'],
  export: ['your export', 'your export'],
  me: ['your account', 'your account'],
  consent: ['the notice', 'the notice'],
  auth: ['sign-in', 'sign-in'],
  diagnostics: ['the server log', 'the server log'],
  status: ['the server', 'the server'],
  feedback: ['reports', 'a report'],
  triage: ['reports', 'a report'],
  restore: ['a restore', 'a restore'],
  review: ['your weekly review', 'your weekly review'],
  highlights: ['highlights', 'highlights'],
}

// Calls with a name of their own, by method and pattern.
const SPECIAL: Record<string, string> = {
  'POST /auth/register': 'create an account',
  'POST /auth/login': 'sign in',
  'POST /auth/refresh': 'renew sign-in',
  'POST /auth/logout': 'sign out',
  'POST /auth/change-password': 'change your password',
  'GET /status': 'check the server',
  'PUT /consent': 'agree to the notice',
  'DELETE /me': 'close your account',
  'GET /export': 'make your export',
  'POST /diagnostics/client-errors': 'report an app error',
  'GET /diagnostics/requests': 'load the server log',
  'POST /feedback': 'send a report',
  'POST /triage/feedback/fixed': 'mark reports fixed',
  'GET /exercises/stats': 'load your exercises',
  'GET /exercises/:key/history': "load an exercise's sessions",
}

const PAST: Record<string, string> = {
  load: 'Loaded', save: 'Saved', delete: 'Deleted', create: 'Created', sign: 'Signed', renew: 'Renewed',
  change: 'Changed', check: 'Checked', agree: 'Agreed', close: 'Closed', make: 'Made', report: 'Reported', send: 'Sent', mark: 'Marked',
}

/** The verb phrase ("save a meal"), or null for a route no one named. */
const action = (method: string, route: string): string | null => {
  const special = SPECIAL[`${method} ${route}`]
  if (special) return special
  const noun = NOUNS[route.split('/')[1] ?? '']
  if (!noun) return null
  const one = /\/:(id|day|key)/.test(route)
  if (method === 'GET') return `load ${one ? noun[1] : noun[0]}`
  if (method === 'DELETE') return `delete ${noun[1]}`
  return `save ${noun[1]}`
}

// The screens a crash can name, by route pattern.
const SCREENS: Record<string, string> = {
  '/today': 'Today', '/food': 'Food', '/progress': 'Progress', '/more': 'More',
  '/food-entry': 'Add a meal', '/dish-picker': 'Dish picker', '/workout-entry': 'Workout', '/add-weight': 'Weight',
  '/goals': 'Goals', '/goals-setup': 'Goals', '/nutrient-targets': 'Nutrient targets', '/account': 'Account', '/sign-in': 'Signing in', '/sign-up': 'Create account',
  '/welcome': 'Welcome', '/whats-new': "What's new", '/help': 'Help', '/privacy-policy': 'Privacy policy', '/diagnostics': 'Diagnostics',
}

export const screenName = (pattern: string): string => {
  const base = pattern.replace(/\/\[[^\]]+\]/g, '')
  return SCREENS[base] ?? (base.replace(/^\//, '').replace(/[-_/]/g, ' ') || 'the start')
}

/** "Saved a meal", "Couldn't save your weight", "Loaded Today", "App error on Food". */
export const labelOf = (row: DiagRow): string => {
  if (row.source === 'app') return `App error on ${screenName(row.route)}`
  const phrase = action(row.method ?? 'GET', row.route) ?? `${row.method} ${row.route}`
  if (isFailure(row)) return `Couldn't ${phrase}`
  const [verb, ...rest] = phrase.split(' ')
  return PAST[verb] ? `${PAST[verb]} ${rest.join(' ')}` : phrase
}

/** The line under a failure: the server's message, or what no reply usually means. */
export const detailOf = (row: DiagRow): string | null => (kindOf(row) === 'noReply' ? 'No connection, or the server is asleep' : row.message)

/** The badge on a failure: "No reply", "App", or the status. */
export const badgeOf = (row: DiagRow): string | null => {
  const kind = kindOf(row)
  if (kind === 'ok') return null
  if (kind === 'noReply') return 'No reply'
  if (kind === 'appError') return 'App'
  return String(row.status)
}

export type DiagFilter = 'all' | 'failed' | 'slow' | 'app'

export const applyFilter = (rows: DiagRow[], filter: DiagFilter): DiagRow[] => {
  if (filter === 'failed') return rows.filter(isFailedCall)
  if (filter === 'slow') return rows.filter((r) => (r.durationMs ?? 0) > SLOW_MS)
  if (filter === 'app') return rows.filter((r) => r.source === 'app')
  return rows
}

/** Today's calls in the account's zone: how many, how many failed, the median time, the slowest. */
export const summarise = (rows: DiagRow[], zone: string, now: Date = new Date()) => {
  const today = todayIn(zone, now)
  const calls = rows.filter((r) => r.source === 'api' && todayIn(zone, new Date(r.at)) === today)
  const timed = calls.filter((r) => kindOf(r) !== 'noReply').map((r) => r.durationMs).filter((ms): ms is number => ms !== null).sort((a, b) => a - b)
  // A no-reply is a timeout, not a speed: it would always be the slowest.
  const slowest = calls
    .filter((r) => kindOf(r) !== 'noReply' && (r.durationMs ?? 0) > 0)
    .reduce<DiagRow | null>((max, r) => ((r.durationMs ?? 0) > (max?.durationMs ?? -1) ? r : max), null)
  return {
    calls: calls.length,
    failed: calls.filter(isFailedCall).length,
    typical: timed.length ? timed[Math.floor(timed.length / 2)] : null,
    slowest,
    waking: (slowest?.durationMs ?? 0) > WAKING_MS,
  }
}

/** "1.9 s", "85 ms". */
export const formatMs = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`)

/** "13:02" in the account's zone: when a call happened. */
export const timeOf = (at: string, zone: string): string =>
  new Date(at).toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false })
