// Saving the meal on the entry screen: POST for a new one, PATCH for an edit. A new meal the
// server can't take now waits in the offline queue (SNW-55); an edit needs a connection.
import { request } from '@/lib/api/client'
import type { MealPatchBody, MealReply } from '@snack-n-sweat/types'
import { sendKeyed } from '@/lib/idempotency'
import { replanReminders } from '@/lib/reminderSchedule'
import { writeOrQueue } from '@/store/outbox'
import { draftProblem, mealBody, type MealDraft } from './draft'

export type SaveResult = { saved: true } | { saved: false; queued: true }

export const saveMeal = async (draft: MealDraft): Promise<SaveResult> => {
  // Never send or queue what the server refuses: a queued meal would fail later, out of sight.
  const problem = draftProblem(draft)
  if (problem) throw new Error(problem)
  const body = mealBody(draft)
  if (draft.mealId) {
    const { clientId: _c, ...patch } = body
    const path = `/meals/${draft.mealId}`
    await sendKeyed(`meal:${draft.mealId}:edit`, 'PATCH', path, patch, (idempotencyKey) =>
      request<MealReply>('PATCH', path, patch satisfies MealPatchBody, { idempotencyKey }))
  }
  else if ((await writeOrQueue(`meal:new:${draft.clientId}`, { kind: 'meal', body })) === 'queued') return { saved: false, queued: true }
  // A logged slot takes today's reminder for it off the week's plan.
  void replanReminders()
  return { saved: true }
}
