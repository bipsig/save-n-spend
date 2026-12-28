import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Screen from '@/components/shell/Screen'
import StatusStrip from '@/components/shell/StatusStrip'
import GoalStepper from '@/components/goals/GoalStepper'
import Sheet from '@/components/sheets/Sheet'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import type { Goals, MeReply } from '@snack-n-sweat/types'
import { messageOf } from '@/lib/api/error'
import { HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { EMPTY_GOALS, GOAL_FIELDS, goalText, parseGoal, type GoalField } from '@/lib/goals'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { saveGoals } from '@/lib/saveGoals'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { radius, spacing, useColors } from '@/theme'

// More > Goals (design 2.7, mockup 06): the four goals as rows; each opens its stepper in a
// sheet. Privacy mode masks the values; a tap on a masked row peeks first.
export default function GoalsScreen() {
  const c = useColors()
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const saved = useSession((s) => s.user?.goals)
  const { data, fromCache } = useApiQuery<MeReply>('/me')
  const goals: Goals = data?.user.goals ?? saved ?? EMPTY_GOALS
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
  return (
    <Screen title="Goals" back>
      <StatusStrip fromCache={fromCache} />
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
        {GOAL_FIELDS.map((field) => (
          <Pressable
            key={field.key}
            onPress={() => open(field)}
            disabled={paused}
            accessibilityRole="button"
            accessibilityLabel={`${field.label}, ${masked && goals[field.key] !== null ? HIDDEN_LABEL : goalText(field, goals[field.key], false)}`}
            accessibilityHint={masked ? 'Shows the figures for a moment' : 'Opens it to change'}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
          >
            <AppText size="sm" weight="semibold" style={styles.flex}>{field.label}</AppText>
            <AppText size="sm" weight="black" color={goals[field.key] === null ? 'inkDim' : 'ink'}>{goalText(field, goals[field.key], masked)}</AppText>
            <Icon name="chevronRight" size={20} color="gray500" />
          </Pressable>
        ))}
      </View>
      <AppText size="xs" color="inkDim">Your own numbers, set by you. Today and Progress show how you're doing against them. Change or clear them any time.</AppText>

      <Sheet visible={editing !== null} onClose={() => setEditing(null)} label={editing?.label ?? 'Goal'}>
        {editing && (
          <>
            <GoalStepper field={editing} text={text} onChangeText={setText} />
            {error && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
            <Button
              label="Save goal"
              onPress={() => parsed?.ok && void save(parsed.value)}
              disabled={!parsed?.ok || parsed.value === current}
              loading={busy}
            />
            {current !== null && <Button label="Clear this goal" variant="ghost" size="sm" onPress={() => void save(null)} disabled={busy} />}
          </>
        )}
      </Sheet>
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 },
})
