// The one way a screen reads from the API. Every hook returns this shape, and a list is `data`
// (an empty array while loading), with no `items` alias (design 12.4, question 6).
import { useCallback } from 'react'
import { QueryClient, useQuery } from '@tanstack/react-query'
import { request, setOnWrite } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'

/** Opening a screen within this reuses what it has. */
export const STALE_MS = 30_000

export const queryClient = new QueryClient({
  defaultOptions: {
    // The client answers offline from the saved copy, so a query always runs and isn't retried.
    queries: { staleTime: STALE_MS, networkMode: 'always', retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
  },
})

// shortcut: a write marks every read stale rather than only the ones it changed; fine for a
// handful of screens, map paths to queries (as Save n Spend's lib/query/invalidate.ts does) when
// refetches start to cost.
setOnWrite(() => {
  void queryClient.invalidateQueries()
})

// Signed out (or the account deleted): drop every answer, so nothing refetches without a token
// and the next account starts empty.
useSession.subscribe((state, prev) => {
  if (prev.status === 'authed' && state.status !== 'authed') queryClient.clear()
})

// Back online, or no longer paused: what's on screen refetches once.
useConnectivity.subscribe((state, prev) => {
  if ((prev.offline && !state.offline) || (prev.paused && !state.paused)) void queryClient.invalidateQueries()
})

/** Reads `path` again only when its answer is older than STALE_MS. A write has already read every
 * screen's answers again, so coming back to a screen after one costs no second read. */
export const refetchIfStale = (path: string) => {
  const owner = useSession.getState().user?._id
  // cancelRefetch false: a read already on its way (the screen's first) is joined, not restarted.
  if (owner) void queryClient.refetchQueries({ queryKey: [owner, path], stale: true }, { cancelRefetch: false })
}

export type ApiQuery<T> = {
  data: T | undefined
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
  /** When the data on screen was fetched; for a saved copy, when it was saved. */
  fetchedAt: number | null
  fromCache: boolean
}

/** `path` null waits (a screen that needs an id it doesn't have yet). */
export const useApiQuery = <T>(path: string | null): ApiQuery<T> => {
  // In the key, so a second account on this phone never sees the first one's answers.
  const owner = useSession((s) => s.user?._id ?? null)
  const query = useQuery({
    queryKey: [owner, path],
    enabled: path !== null && owner !== null,
    queryFn: () => request<T>('GET', path as string),
  })
  const { refetch: run } = query
  const refetch = useCallback(async () => {
    await run()
  }, [run])

  return {
    data: query.data?.data,
    loading: query.isPending && query.fetchStatus !== 'idle',
    error: query.error ? messageOf(query.error) : null,
    refetch,
    fetchedAt: query.data?.fetchedAt ?? null,
    fromCache: query.data?.fromCache ?? false,
  }
}
