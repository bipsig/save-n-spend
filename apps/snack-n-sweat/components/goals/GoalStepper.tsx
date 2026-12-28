import { Pressable, StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import { goalProblem, stepGoal, type GoalField } from '@/lib/goals'
import { haptics } from '@/lib/haptics'
import { spacing, touchTarget, useColors } from '@/theme'

type Props = {
  field: GoalField
  /** What's typed; empty is "not set". */
  text: string
  onChangeText: (text: string) => void
}

// One goal: its label, − the field +, and the unit. Typed or stepped; the steps stay in the
// server's bounds (lib/goals).
export default function GoalStepper({ field, text, onChangeText }: Props) {
  const c = useColors()
  const value = field.fromText(text)
  const problem = goalProblem(field, text)
  const step = (dir: 1 | -1) => {
    haptics.select()
    onChangeText(field.toText(stepGoal(field, problem ? null : value, dir)))
  }
  const button = (dir: 1 | -1) => {
    const atEnd = value !== null && !problem && (dir === 1 ? value >= field.max : value <= field.min)
    return (
      <Pressable
        onPress={() => step(dir)}
        disabled={atEnd}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`${dir === 1 ? 'More' : 'Less'}, ${field.label}`}
        style={({ pressed }) => [styles.step, { backgroundColor: c.surface2, borderColor: c.fieldBorder }, (pressed || atEnd) && { opacity: 0.5 }]}
      >
        <AppText size="lg" weight="black" color="inkSecondary">{dir === 1 ? '+' : '−'}</AppText>
      </Pressable>
    )
  }
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <AppText size="sm" weight="bold" style={styles.flex}>{field.label}</AppText>
        <AppText size="xs" color="inkDim">{field.sub}</AppText>
      </View>
      <View style={styles.row}>
        {button(-1)}
        <View style={styles.flex}>
          <Input
            value={text}
            onChangeText={onChangeText}
            placeholder="Not set"
            keyboardType={field.key === 'targetWeightG' ? 'decimal-pad' : 'number-pad'}
            accessibilityLabel={`${field.label}, ${field.unit}`}
            rightSlot={<AppText size="sm" color="inkDim">{field.unit}</AppText>}
            style={styles.center}
          />
        </View>
        {button(1)}
      </View>
      {problem && (
        <View style={styles.problem}>
          <Icon name="alert" size={14} color="danger" />
          <AppText size="xs" weight="bold" color="danger">{problem}</AppText>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  step: { width: touchTarget, height: touchTarget, borderRadius: touchTarget / 2, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  problem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
})
