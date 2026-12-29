import { useState } from 'react'
import { router } from 'expo-router'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import FormError from '@/components/ui/FormError'
import Input from '@/components/ui/Input'
import { put } from '@/lib/api/client'
import { replanReminders } from '@/lib/reminderSchedule'
import { messageOf } from '@/lib/api/error'
import type { WeightBody, WeightReply } from '@snack-n-sweat/types'
import { todayIn } from '@/lib/days'
import { haptics } from '@/lib/haptics'
import { sendKeyed } from '@/lib/idempotency'
import { weightProblem, weightToGrams } from '@/lib/workout/weight'
import { useSession } from '@/store/session'

// Today's weight (design 2.7): one a day, a second entry replaces the first. It also feeds the
// burned estimate for workouts on or after today.
export default function AddWeight() {
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problem = weightProblem(text)

  const save = async () => {
    const grams = weightToGrams(text)
    if (grams === null) return
    setError(null)
    setBusy(true)
    const day = todayIn(timeZone)
    const body: WeightBody = { weightG: grams }
    try {
      await sendKeyed(`weight:${day}`, 'PUT', `/weights/${day}`, body, (idempotencyKey) => put<WeightReply>(`/weights/${day}`, body, { idempotencyKey }))
      haptics.success()
      void replanReminders()
      router.back()
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <ScreenScaffold
      title="Add weight"
      back
      peek={false}
      footer={
        <>
          <FormError message={error} />
          <Button label="Save weight" onPress={() => void save()} disabled={!text || !!problem} loading={busy} />
        </>
      }
    >
      <Input label="Weight in kg" placeholder="71.4" value={text} onChangeText={setText} keyboardType="decimal-pad" autoFocus error={text ? (problem ?? undefined) : undefined} />
      <AppText size="xs" color="inkDim">For today. A second weight today replaces this one. It is used for calories burned from today on.</AppText>
    </ScreenScaffold>
  )
}
