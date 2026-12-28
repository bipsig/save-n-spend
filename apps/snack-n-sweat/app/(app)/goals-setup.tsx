import { useState } from 'react'
import { router } from 'expo-router'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import GoalStepper from '@/components/goals/GoalStepper'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import FormError from '@/components/ui/FormError'
import type { Goals } from '@snack-n-sweat/types'
import { useFirstRun } from '@/lib/account'
import { messageOf } from '@/lib/api/error'
import { EMPTY_GOALS, GOAL_FIELDS, parseGoal, type GoalKey } from '@/lib/goals'
import { saveGoals } from '@/lib/saveGoals'
import { toast } from '@/store/toast'

const EMPTY_TEXT: Record<GoalKey, string> = { kcalTarget: '', workoutsPerWeek: '', targetWeightG: '', waterGlasses: '' }

const done = () => {
  useFirstRun.setState({ goals: false })
  router.replace('/today')
}

// Once, right after sign-up (design 2.2 step 3, mockup 06): every goal optional, nothing
// filled in for the person, and "Skip for now" goes straight to Today.
export default function GoalsSetup() {
  const [text, setText] = useState(EMPTY_TEXT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const parsed = GOAL_FIELDS.map((f) => [f.key, parseGoal(f, text[f.key])] as const)
  const valid = parsed.every(([, p]) => p.ok)
  const goals: Goals = { ...EMPTY_GOALS }
  for (const [key, p] of parsed) if (p.ok) goals[key] = p.value
  const anySet = Object.values(goals).some((v) => v !== null)

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await saveGoals(goals)
      toast.success('Goals saved')
      done()
    }
    catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <ScreenScaffold
      title="Your goals"
      peek={false}
      footer={(
        <>
          <FormError message={error} />
          <Button label="Save goals" onPress={() => void save()} disabled={!valid || !anySet} loading={busy} />
          <Button label="Skip for now" variant="ghost" size="sm" onPress={done} disabled={busy} />
        </>
      )}
    >
      <AppText size="sm" color="inkDim">Set what suits you. {'You can change these any time in More > Goals, or skip them.'}</AppText>
      {GOAL_FIELDS.map((f) => (
        <GoalStepper key={f.key} field={f} text={text[f.key]} onChangeText={(t) => setText((prev) => ({ ...prev, [f.key]: t }))} />
      ))}
    </ScreenScaffold>
  )
}
