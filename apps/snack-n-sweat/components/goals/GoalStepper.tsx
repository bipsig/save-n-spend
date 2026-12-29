import { StyleSheet, View } from 'react-native'
import type { TextInputProps } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import { StepButton } from '@/components/ui/Stepper'
import { goalProblem, stepGoal, type GoalField } from '@/lib/goals'
import { spacing } from '@/theme'

type Props = {
  field: GoalField
  /** What's typed; empty is "not set". */
  text: string
  onChangeText: (text: string) => void
  /** gorhom's BottomSheetTextInput when the stepper sits in a sheet. */
  InputComponent?: React.ComponentType<TextInputProps>
}

// One goal: its label, − the field +, and the unit. Typed or stepped; the steps stay in the
// server's bounds (lib/goals).
export default function GoalStepper({ field, text, onChangeText, InputComponent }: Props) {
  const value = field.fromText(text)
  const problem = goalProblem(field, text)
  const atEnd = (dir: 1 | -1) => value !== null && !problem && (dir === 1 ? value >= field.max : value <= field.min)
  const step = (dir: 1 | -1) => onChangeText(field.toText(stepGoal(field, problem ? null : value, dir)))
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <AppText size="sm" weight="bold" style={styles.flex}>{field.label}</AppText>
        <AppText size="xs" color="inkDim">{field.sub}</AppText>
      </View>
      <View style={styles.row}>
        <StepButton dir={-1} label={field.label} onPress={() => step(-1)} disabled={atEnd(-1)} />
        <View style={styles.flex}>
          <Input
            value={text}
            onChangeText={onChangeText}
            placeholder="Not set"
            keyboardType={field.key === 'targetWeightG' ? 'decimal-pad' : 'number-pad'}
            accessibilityLabel={`${field.label}, ${field.unit}`}
            rightSlot={<AppText size="sm" color="inkDim">{field.unit}</AppText>}
            InputComponent={InputComponent}
            style={styles.center}
          />
        </View>
        <StepButton dir={1} label={field.label} onPress={() => step(1)} disabled={atEnd(1)} />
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
  center: { textAlign: 'center' },
  problem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
})
