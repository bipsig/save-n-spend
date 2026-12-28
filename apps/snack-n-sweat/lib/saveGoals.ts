// PUT /goals replaces all four, so every save sends the whole set; the reply goes into the
// session's user, so Today, Progress and the goals screen read the same figures.
import { put } from '@/lib/api/client'
import type { Goals, GoalsBody, GoalsReply } from '@snack-n-sweat/types'
import { sendKeyed } from '@/lib/idempotency'
import { useSession } from '@/store/session'

export const saveGoals = async (goals: Goals): Promise<Goals> => {
  const body: GoalsBody = goals
  const reply = await sendKeyed('goals', 'PUT', '/goals', body, (idempotencyKey) => put<GoalsReply>('/goals', body, { idempotencyKey }))
  const { user, setUser } = useSession.getState()
  if (user) setUser({ ...user, goals: reply.goals })
  return reply.goals
}
