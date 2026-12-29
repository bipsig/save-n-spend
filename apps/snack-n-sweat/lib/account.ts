// The account actions screens call. Each ends in the session store; the root route then
// shows the right screen, so no screen navigates after signing in or out.
import { patch, post, put, request } from '@/lib/api/client'
import type { AuthReply, ChangePasswordBody, ConsentReply, MePatchBody, MeReply, TokenPair } from '@snack-n-sweat/types'
import type { TriageFlag } from '@/lib/api/contract'
import { sendKeyed } from '@/lib/idempotency'
import { NOTICE_VERSION } from '@/lib/notice'
import { loginBody, phoneZone, registerBody, type SignUpFields } from '@/lib/signUp'
import { create } from 'zustand'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useSession } from '@/store/session'

/** A line Welcome shows once after the account is gone. */
export const useFarewell = create<{ message: string | null }>(() => ({ message: null }))

/** Set by sign-up: the goals screen comes once before Today (design 2.2 step 3). */
export const useFirstRun = create<{ goals: boolean }>(() => ({ goals: false }))

export const signUp = async (fields: SignUpFields): Promise<void> => {
  const reply = await post<AuthReply>('/auth/register', registerBody(fields, phoneZone()))
  useFirstRun.setState({ goals: true })
  await useSession.getState().signIn({ ...reply, consentCurrent: true })
}

export const signIn = async (email: string, password: string): Promise<void> => {
  const reply = await post<AuthReply & TriageFlag>('/auth/login', loginBody(email, password))
  await useSession.getState().signIn(reply)
}

export const agreeToNotice = async (): Promise<void> => {
  const body = { noticeVersion: NOTICE_VERSION, adult: true, agree: true }
  const { consent } = await sendKeyed('consent', 'PUT', '/consent', body, (idempotencyKey) => put<ConsentReply>('/consent', body, { idempotencyKey }))
  const { user, setUser } = useSession.getState()
  if (user) setUser({ ...user, consent }, true)
}

/** The server ends every other session and returns a new pair for this phone. */
export const changePassword = async (currentPassword: string, newPassword: string): Promise<void> => {
  const body: ChangePasswordBody = { currentPassword, newPassword }
  const pair = await post<TokenPair>('/auth/change-password', body)
  await useSession.getState().setTokens(pair)
}

/** Every day key and time from now on is cut in this zone (design 3). */
export const setTimeZone = async (timeZone: string): Promise<void> => {
  const body: MePatchBody = { timeZone }
  const { user } = await sendKeyed('me:zone', 'PATCH', '/me', body, (idempotencyKey) => patch<MeReply>('/me', body, { idempotencyKey }))
  useSession.getState().setUser(user)
}

/** Ends this phone's session on the server too; signs out here whatever the server says. */
export const signOut = async (): Promise<void> => {
  // A delete still in its undo window goes now, while there is a token to send it with.
  await usePendingDeletes.getState().flushAll()
  const refreshToken = useSession.getState().tokens?.refreshToken
  if (refreshToken) await post('/auth/logout', { refreshToken }).catch(() => {})
  await useSession.getState().signOut()
}

/**
 * Closes the account, as Save n Spend does: the server ends every session and keeps the data,
 * and signing in again with the same email and password reopens it.
 */
export const deleteAccount = async (password: string): Promise<void> => {
  await request<null>('DELETE', '/me', { password })
  useFarewell.setState({ message: 'Account deleted. Sign in again to reopen it.' })
  await useSession.getState().signOut()
}
