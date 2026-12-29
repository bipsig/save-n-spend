// One error type for every failed request, read from the server's envelope (@snack-n-sweat/types).
// Pure, so it's tested under node.
import type { ApiErrorBody, ApiErrorCode, ApiIssue, ApiOk } from '@snack-n-sweat/types'

/** Status 0 means nothing answered: offline, or a reply that wasn't the API's. */
export class ApiError extends Error {
  status: number
  code: ApiErrorCode | 'offline'
  issues: ApiIssue[]
  requestId: string | null
  retryAfterS: number | null

  constructor(status: number, code: ApiError['code'], message: string, extra: Partial<Pick<ApiError, 'issues' | 'requestId' | 'retryAfterS'>> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.issues = extra.issues ?? []
    this.requestId = extra.requestId ?? null
    this.retryAfterS = extra.retryAfterS ?? null
  }

  /** The server is up but Snack n Sweat is switched off or its database isn't ready. */
  get paused(): boolean {
    return this.code === 'paused'
  }
}

export const OFFLINE_MESSAGE = "Can't reach Snack n Sweat. Check your connection and try again."
export const WAKING_MESSAGE = 'The server is waking up. Try again in a moment.'
const UNREADABLE_MESSAGE = 'Something went wrong on our side. Please try again'

export const offlineError = (): ApiError => new ApiError(0, 'offline', OFFLINE_MESSAGE)

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  }
  catch {
    return null
  }
}

/** A 2xx body: the envelope's `data`, or `ok: false` when it isn't the API's envelope
 *  (a captive portal, a gateway page). A 204 has no body and reads as `null`. */
export const readSuccessBody = (status: number, text: string): { ok: true; data: unknown } | { ok: false } => {
  if (status === 204 || text === '') return { ok: true, data: null }
  const body = parse(text) as ApiOk<unknown> | null
  return body && body.success === true && 'data' in body ? { ok: true, data: body.data } : { ok: false }
}

/** A non-2xx reply. Render's gateway answers 502/503/504 with its own page while an instance
 *  boots; that reads as `waking`, apart from the API's own 503 `paused`. */
export const errorFromResponse = (status: number, text: string, retryAfter: string | null): ApiError => {
  const body = parse(text) as ApiErrorBody | null
  const retryAfterS = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null
  if (body && body.success === false && typeof body.code === 'string') {
    return new ApiError(status, body.code, body.message, { issues: body.issues, requestId: body.requestId, retryAfterS })
  }
  if (status === 502 || status === 503 || status === 504) return new ApiError(status, 'internal', WAKING_MESSAGE, { retryAfterS })
  return new ApiError(status, 'internal', UNREADABLE_MESSAGE)
}

/** True for the gateway's reply while Render boots the instance. */
export const isWaking = (err: ApiError): boolean => err.message === WAKING_MESSAGE && err.code === 'internal'

/** A failed save split for a form (Save n Spend's lib/apiError splitIssues): each field's own
 *  problem under that field, and whatever is left above the button. */
export const splitIssues = <K extends string>(err: unknown, fields: Record<K, string>, fallback: string): { byField: Partial<Record<K, string>>; rest: string | null } => {
  const byField: Partial<Record<K, string>> = {}
  if (!(err instanceof ApiError)) return { byField, rest: fallback }
  for (const key of Object.keys(fields) as K[]) {
    const issue = err.issues.find((i) => i.path === fields[key])
    if (issue) byField[key] = issue.message
  }
  return { byField, rest: Object.keys(byField).length ? null : err.message || fallback }
}

/** The message a screen shows for any thrown value. */
export const messageOf = (err: unknown): string =>
  err instanceof ApiError ? err.message : UNREADABLE_MESSAGE
