// PUT /nutrient-targets replaces the set, so every save sends the whole map; the reply goes into
// the session's user, so Goals, the targets screen and Today read the same set. Its own route,
// apart from PUT /goals (SNW-67 design 6). SNW-113: with each target's kind, as the second body,
// only to a server whose /me carried kinds; the reply's kinds go into the session too.
import { put } from '@/lib/api/client'
import type { Nutrients, NutrientTargetsBody, NutrientTargetsReply, TargetKinds } from '@snack-n-sweat/types'
import { sendKeyed } from '@/lib/idempotency'
import { serverHasKinds, targetsBody } from '@/lib/nutrients/targets'
import { useSession } from '@/store/session'

/** `hasKinds`: whether the /me the screen read carried kinds; the session's user when not given. */
export const saveNutrientTargets = async (targets: Nutrients, kinds: TargetKinds = {}, hasKinds = serverHasKinds(useSession.getState().user)): Promise<NutrientTargetsReply> => {
  const body: NutrientTargetsBody = targetsBody(targets, kinds, hasKinds)
  const reply = await sendKeyed('nutrient-targets', 'PUT', '/nutrient-targets', body, (idempotencyKey) => put<NutrientTargetsReply>('/nutrient-targets', body, { idempotencyKey }))
  const { user, setUser } = useSession.getState()
  if (user) setUser({ ...user, nutrientTargets: reply.nutrientTargets, ...(reply.nutrientTargetKinds ? { nutrientTargetKinds: reply.nutrientTargetKinds } : {}) })
  return reply
}
