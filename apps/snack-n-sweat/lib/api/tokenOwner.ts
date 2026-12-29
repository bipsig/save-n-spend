// Who a token belongs to (its `sub`). Its own file, free of any import, so the session store can
// use it without importing the client (which imports the session store).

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
