// Saving the meal on the entry screen: POST for a new one, PATCH for an edit. Offline, the draft
// stays on the phone and the screen says so; a POST whose clientId already reached the server is
// treated as saved.
import { request } from '@/lib/api/client'
import { ApiError } from '@/lib/api/error'
import type { MealPatchBody, MealReply } from '@snack-n-sweat/types'
import { sendKeyed } from '@/lib/idempotency'
import { replanReminders } from '@/lib/reminderSchedule'
import { clearDraft, mealBody, saveDraft, type MealDraft } from './draft'

export type SaveResult = { saved: true } | { saved: false; draft: true }

export const saveMeal = async (draft: MealDraft): Promise<SaveResult> => {
  const body = mealBody(draft)
  try {
    if (draft.mealId) {
      const { clientId: _c, ...patch } = body
      const path = `/meals/${draft.mealId}`
      await sendKeyed(`meal:${draft.mealId}:edit`, 'PATCH', path, patch, (idempotencyKey) =>
        request<MealReply>('PATCH', path, patch satisfies MealPatchBody, { idempotencyKey }))
    }
    else {
      await sendKeyed(`meal:new:${draft.clientId}`, 'POST', '/meals', body, (idempotencyKey) =>
        request<MealReply>('POST', '/meals', body, { idempotencyKey }))
    }
  }
  catch (err) {
    if (err instanceof ApiError && err.code === 'offline' && !draft.mealId) {
      await saveDraft(draft)
      return { saved: false, draft: true }
    }
    if (!(err instanceof ApiError && err.code === 'duplicate' && !draft.mealId)) throw err
  }
  await clearDraft()
  // A logged slot takes today's reminder for it off the week's plan.
  void replanReminders()
  return { saved: true }
}
