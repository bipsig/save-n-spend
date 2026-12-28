// The account actions screens call. Each ends in the session store; the root route then
// shows the right screen, so no screen navigates after signing in or out.
import { post, put, request } from '@/lib/api/client'
import type { AuthReply, ConsentReply, EraseReply } from '@/lib/api/contract'
import { sendKeyed } from '@/lib/idempotency'
import { NOTICE_VERSION } from '@/lib/notice'
import { loginBody, phoneZone, registerBody, type SignUpFields } from '@/lib/signUp'
import { create } from 'zustand'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useSession } from '@/store/session'

/** A line Welcome shows once after the account is gone. */
export const useFarewell = create<{ message: string | null }>(() => ({ message: null }))

export const signUp = async (fields: SignUpFields): Promise<void> => {
  const reply = await post<AuthReply>('/auth/register', registerBody(fields, phoneZone()))
  await useSession.getState().signIn({ ...reply, consentCurrent: true })
}

export const signIn = async (email: string, password: string): Promise<void> => {
  const reply = await post<AuthReply>('/auth/login', loginBody(email, password))
  await useSession.getState().signIn(reply)
}

export const agreeToNotice = async (): Promise<void> => {
  const body = { noticeVersion: NOTICE_VERSION, adult: true, agree: true }
  const { consent } = await sendKeyed('consent', 'PUT', '/consent', body, (idempotencyKey) => put<ConsentReply>('/consent', body, { idempotencyKey }))
  const { user, setUser } = useSession.getState()
  if (user) setUser({ ...user, consent }, true)
}

/** Ends this phone's session on the server too; signs out here whatever the server says. */
export const signOut = async (): Promise<void> => {
  // A delete still in its undo window goes now, while there is a token to send it with.
  await usePendingDeletes.getState().flushAll()
  const refreshToken = useSession.getState().tokens?.refreshToken
  if (refreshToken) await post('/auth/logout', { refreshToken }).catch(() => {})
  await useSession.getState().signOut()
}

/** Withdraws consent: deletes the account and erases its data (design 2.8). */
export const deleteAccount = async (password: string): Promise<EraseReply> => {
  const { data: reply } = await request<EraseReply>('DELETE', '/me', { password })
  useFarewell.setState({ message: 'Account deleted and your data erased' })
  await useSession.getState().signOut()
  return reply
}
