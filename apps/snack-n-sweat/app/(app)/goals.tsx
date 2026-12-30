import { useRef, useState } from 'react'
import { StyleSheet } from 'react-native'
import { router } from 'expo-router'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import SettingsRow from '@/components/rows/SettingsRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import GoalStepper from '@/components/goals/GoalStepper'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import type { Goals, MeReply } from '@snack-n-sweat/types'
import { messageOf } from '@/lib/api/error'
import { HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { EMPTY_GOALS, GOAL_FIELDS, goalText, parseGoal, type GoalField, type GoalKey } from '@/lib/goals'
import type { IconName } from '@/lib/icons'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { targetsOf, targetsSummary } from '@/lib/nutrients/targets'
import { saveGoals } from '@/lib/saveGoals'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import type { ChipTint } from '@/theme'
import { spacing } from '@/theme'

const CHIP: Record<GoalKey, { icon: IconName; tint: ChipTint }> = {
  kcalTarget: { icon: 'meal', tint: 'orange' },
  workoutsPerWeek: { icon: 'workout', tint: 'violet' },
  targetWeightG: { icon: 'weight', tint: 'teal' },
  waterGlasses: { icon: 'water', tint: 'blue' },
}

// More > Goals (design 2.7, mockup 06): the four goals as rows; each opens its stepper in a
// sheet. Privacy mode masks the values; a tap on a masked row peeks first.
export default function GoalsScreen() {
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const saved = useSession((s) => s.user?.goals)
  const { data, fromCache } = useApiQuery<MeReply>('/me')
  const goals: Goals = data?.user.goals ?? saved ?? EMPTY_GOALS
  const savedTargets = useSession((s) => s.user?.nutrientTargets)
  // Names only, never the numbers, so the row needs no mask.
  const nutrients = targetsSummary(targetsOf(data?.user.nutrientTargets ?? savedTargets))
  const [editing, setEditing] = useState<GoalField | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = (field: GoalField) => {
    if (masked) return useSettings.getState().peek()
    const value = goals[field.key]
    setText(value === null ? '' : field.toText(value))
    setError(null)
    setEditing(field)
  }

  const save = async (value: number | null) => {
    if (!editing) return
    setBusy(true)
    setError(null)
    try {
      await saveGoals({ ...goals, [editing.key]: value })
      toast.success(value === null ? `${editing.label} cleared` : 'Goal saved')
      setEditing(null)
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  const parsed = editing ? parseGoal(editing, text) : null
  const current = editing ? goals[editing.key] : null
  const sheet = usePresented(editing !== null)
  // The goal stays drawn while the sheet slides away after a save.
  const lastField = useRef<GoalField | null>(null)
  if (editing) lastField.current = editing
  const sheetField = editing ?? lastField.current
  return (
    <ScreenScaffold title="Goals" back strip={<StatusStrip fromCache={fromCache} />}>
      <Card padded={false} style={styles.group}>
        {GOAL_FIELDS.map((field, i) => (
          <SettingsRow
            key={field.key}
            kind="value"
            first={i === 0}
            icon={CHIP[field.key].icon}
            tint={CHIP[field.key].tint}
            label={field.label}
            value={goalText(field, goals[field.key], masked)}
            locked={paused}
            accessibilityLabel={`${field.label}, ${masked && goals[field.key] !== null ? HIDDEN_LABEL : goalText(field, goals[field.key], false)}`}
            onPress={() => open(field)}
          />
        ))}
      </Card>
      {/* Nutrient targets (SNW-67 design 9.4): their own screen and route, apart from the four goals. */}
      <Card padded={false} style={styles.group}>
        <SettingsRow
          kind="value"
          first
          icon="list"
          tint="teal"
          label="Nutrient targets"
          sub={nutrients.sub}
          value={nutrients.value}
          locked={paused}
          onPress={() => router.push('/nutrient-targets')}
        />
      </Card>
      <AppText size="xs" color="inkDim" style={styles.note}>Your own numbers, set by you. Today and Progress show how you're doing against them. Change or clear them any time. Snack n Sweat doesn't suggest amounts.</AppText>

      <AppSheet
        ref={sheet}
        onDismiss={() => setEditing(null)}
        footer={
          sheetField && (
            <SheetFooter error={error}>
              <Button
                label="Save goal"
                onPress={() => parsed?.ok && void save(parsed.value)}
                disabled={!parsed?.ok || parsed.value === current}
                loading={busy}
              />
              {current !== null && <Button label="Clear this goal" variant="ghost" size="sm" onPress={() => void save(null)} disabled={busy} />}
            </SheetFooter>
          )
        }
      >
        {sheetField && <GoalStepper field={sheetField} text={text} onChangeText={setText} InputComponent={BottomSheetTextInput} />}
      </AppSheet>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  group: { paddingVertical: 2 },
  note: { paddingHorizontal: 2, marginTop: -spacing.sm },
})
