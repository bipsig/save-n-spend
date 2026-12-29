// Every request to snw-api goes through `request`: the access token, the envelope, one refresh
// when the access token has run out, the saved copy for a GET nothing answered, and the
// connectivity and paused flags. Shaped like Save n Spend's lib/api.ts; its own code (D9).
import { useSession } from '@/store/session'
import { useConnectivity } from '@/store/connectivity'
import * as offlineCache from '@/lib/offlineCache'
import { useRequestLog } from '@/store/requestLog'
import { APP_VERSION, BASE_URL } from './base'
import { makeRequestId } from './requestId'
import { routePattern } from './routePattern'
import { ApiError, errorFromResponse, isWaking, offlineError, readSuccessBody } from './error'
import type { RefreshBody, TokenPair } from '@snack-n-sweat/types'

export { ApiError }

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type RequestOptions = {
  /** Same key on every retry of one intent (lib/idempotency.ts). */
  idempotencyKey?: string
  /** False for exports and the tables: never answered from, or saved to, the offline cache. */
  cache?: boolean
  /** Extra headers, such as `If-None-Match` for the tables. */
  headers?: Record<string, string>
  /** The reply is a file (GET /export), not the envelope: `data` is its text. */
  raw?: boolean
}

/** A read's data, when it was fetched, and whether it is the saved copy. */
export type Fetched<T> = { data: T; fetchedAt: number; fromCache: boolean; status: number; headers: Headers | null }

/** Who a token belongs to (its `sub`), so saved copies are only ever read back for that user.
 *  Not a check of the token: the server does that. */
export const tokenOwner = (token: string | null | undefined): string | null => {
  const payload = token?.split('.')[1]
  if (!payload) return null
  try {
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    const sub = (JSON.parse(json) as { sub?: unknown }).sub
    return typeof sub === 'string' ? sub : null
  }
  catch {
    return null
  }
}

/** Called after every write that went through, so reads can refetch. Set by lib/query. */
let onWrite: (path: string) => void = () => {}
export const setOnWrite = (listener: (path: string) => void): void => {
  onWrite = listener
}

// One refresh in flight however many requests found the token expired: the refresh token
// rotates, so a second call with the old one would sign every phone out (design 4.1).
let refreshing: Promise<boolean> | null = null

const refresh = (): Promise<boolean> => (refreshing ??= (async () => {
  try {
    const tokens = useSession.getState().tokens
    if (!tokens) return false
    const body: RefreshBody = { refreshToken: tokens.refreshToken }
    const res = await fetch(`${BASE_URL}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const parsed = readSuccessBody(res.status, await res.text())
    if (res.ok && parsed.ok) {
      await useSession.getState().setTokens(parsed.data as TokenPair)
      return true
    }
    // Refused: the session is over. Anything else (a gateway page) leaves it for the next try.
    if (res.status === 401) await useSession.getState().signOut()
    return false
  }
  catch {
    throw offlineError()
  }
  finally {
    refreshing = null
  }
})())

const send = (method: Method, path: string, body: unknown, opts: RequestOptions, token: string | undefined, requestId: string) =>
  fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Request-Id': requestId,
      'X-App-Version': APP_VERSION,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
      ...opts.headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })

export const request = async <T>(method: Method, path: string, body?: unknown, opts: RequestOptions = {}): Promise<Fetched<T>> => {
  const connectivity = useConnectivity.getState()
  const cacheable = method === 'GET' && opts.cache !== false
  const owner = tokenOwner(useSession.getState().tokens?.accessToken)

  // One Ref per call, sent to the server (which logs under it) and kept on the phone, so the
  // Ref in an error finds the same request on both sides.
  const requestId = makeRequestId()
  const started = Date.now()
  const record = (status: number, message?: string) =>
    useRequestLog.getState().add({
      requestId,
      method,
      route: routePattern(path),
      status,
      durationMs: Date.now() - started,
      at: new Date(started).toISOString(),
      ...(message ? { message } : {}),
    })

  const fromCache = async (): Promise<Fetched<T> | null> => {
    const saved = cacheable ? await offlineCache.read<T>(path, owner) : null
    return saved ? { ...saved, fromCache: true, status: 0, headers: null } : null
  }

  const attempt = async (): Promise<{ res: Response; text: string } | null> => {
    try {
      const res = await send(method, path, body, opts, useSession.getState().tokens?.accessToken, requestId)
      return { res, text: await res.text() }
    }
    catch {
      return null
    }
  }

  let reply = await attempt()
  // Change password is the one /auth route behind sign-in, so an expired token refreshes there too.
  const isAuthRoute = path.startsWith('/auth/') && path !== '/auth/change-password'
  if (reply && reply.res.status === 401 && !isAuthRoute && useSession.getState().tokens) {
    let renewed = false
    try {
      renewed = await refresh()
    }
    catch {
      reply = null // the refresh itself got no answer: offline, below
    }
    if (renewed) reply = await attempt()
    else if (reply) {
      const err = errorFromResponse(401, reply.text, null)
      record(401, err.message)
      throw err
    }
  }

  if (!reply) {
    record(0, 'No response')
    connectivity.reportOffline()
    const saved = await fromCache()
    if (saved) return saved
    throw offlineError()
  }

  const { res, text } = reply
  connectivity.reportOnline()

  // 304: the caller's own copy (a table) is still current.
  if (res.ok || res.status === 304) {
    const parsed = res.status === 304 ? ({ ok: true, data: null } as const) : opts.raw ? ({ ok: true, data: text } as const) : readSuccessBody(res.status, text)
    if (!parsed.ok) {
      record(res.status, 'The reply could not be read')
      const saved = await fromCache()
      if (saved) return saved
      throw errorFromResponse(502, text, null)
    }
    record(res.status)
    connectivity.reportPaused(false)
    if (cacheable && res.status !== 304) void offlineCache.write(path, parsed.data, owner)
    // Signing out and deleting the account end the session: nothing is left to refetch.
    if (method !== 'GET' && !path.startsWith('/auth/') && !(method === 'DELETE' && path === '/me')) onWrite(path)
    return { data: parsed.data as T, fetchedAt: Date.now(), fromCache: false, status: res.status, headers: res.headers }
  }

  const err = errorFromResponse(res.status, text, res.headers.get('Retry-After'))
  record(res.status, err.message)
  if (err.paused) connectivity.reportPaused(true)
  // A newer notice is out: the root route shows it before anything else (design 2.2).
  if (err.code === 'consent_update_required') useSession.setState({ consentCurrent: false })
  // A paused server or a waking gateway: a read shows its saved copy; a write still fails.
  if (err.paused || isWaking(err)) {
    const saved = await fromCache()
    if (saved) return saved
  }
  throw err
}

const dataOf = <T>(fetched: Promise<Fetched<T>>): Promise<T> => fetched.then((r) => r.data)

export const get = <T>(path: string, opts?: RequestOptions) => dataOf(request<T>('GET', path, undefined, opts))
export const post = <T>(path: string, body?: unknown, opts?: RequestOptions) => dataOf(request<T>('POST', path, body, opts))
export const put = <T>(path: string, body?: unknown, opts?: RequestOptions) => dataOf(request<T>('PUT', path, body, opts))
export const patch = <T>(path: string, body?: unknown, opts?: RequestOptions) => dataOf(request<T>('PATCH', path, body, opts))
export const del = <T>(path: string, opts?: RequestOptions) => dataOf(request<T>('DELETE', path, undefined, opts))
