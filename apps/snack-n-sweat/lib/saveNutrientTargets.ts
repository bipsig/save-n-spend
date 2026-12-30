// PUT /nutrient-targets replaces the set, so every save sends the whole map; the reply goes into
// the session's user, so Goals, the targets screen and Today read the same set. Its own route,
// apart from PUT /goals (SNW-67 design 6).
import { put } from '@/lib/api/client'
import type { Nutrients, NutrientTargetsBody, NutrientTargetsReply } from '@snack-n-sweat/types'
import { sendKeyed } from '@/lib/idempotency'
import { useSession } from '@/store/session'

export const saveNutrientTargets = async (targets: Nutrients): Promise<Nutrients> => {
  const body: NutrientTargetsBody = targets
  const reply = await sendKeyed('nutrient-targets', 'PUT', '/nutrient-targets', body, (idempotencyKey) => put<NutrientTargetsReply>('/nutrient-targets', body, { idempotencyKey }))
  const { user, setUser } = useSession.getState()
  if (user) setUser({ ...user, nutrientTargets: reply.nutrientTargets })
  return reply.nutrientTargets
}
