import { StyleSheet, View } from 'react-native'
import { AppText } from './AppText'
import Icon from './Icon'
import PressableScale from './PressableScale'
import { haptics } from '@/lib/haptics'
import { colors, radius, spacing, touchTarget } from '@/theme'

type StepProps = {
  dir: 1 | -1
  onPress: () => void
  disabled?: boolean
  /** What it steps, read after "More" or "Less". */
  label: string
}

// One − or + circle: glass like a header action, deep squeeze as on every small target. The
// select tick is its own, so PressableScale's press tick stays off.
export const StepButton = ({ dir, onPress, disabled = false, label }: StepProps) => (
  <PressableScale
    onPress={() => {
      haptics.select()
      onPress()
    }}
    disabled={disabled}
    haptic={false}
    scaleTo={0.9}
    hitSlop={6}
    accessibilityLabel={`${dir === 1 ? 'More' : 'Less'}, ${label}`}
    style={[styles.step, disabled && styles.disabled]}
  >
    <Icon name={dir === 1 ? 'add' : 'remove'} size={20} color="ink" />
  </PressableScale>
)

type Props = {
  /** "Quantity". */
  label: string
  /** The count as shown. */
  value: string
  onStep: (dir: 1 | -1) => void
  canDecrease?: boolean
  canIncrease?: boolean
}

// − count +, for a small count (an item's quantity). VoiceOver reads the count as one adjustable
// element and swipes up or down to change it.
export default function Stepper({ label, value, onStep, canDecrease = true, canIncrease = true }: Props) {
  return (
    <View style={styles.row}>
      <StepButton dir={-1} label={label} onPress={() => onStep(-1)} disabled={!canDecrease} />
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${label}, ${value}`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          const dir = e.nativeEvent.actionName === 'increment' ? 1 : -1
          if (dir === 1 ? canIncrease : canDecrease) onStep(dir)
        }}
        style={styles.value}
      >
        <AppText size="md" weight="black" numberOfLines={1}>{value}</AppText>
      </View>
      <StepButton dir={1} label={label} onPress={() => onStep(1)} disabled={!canIncrease} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  step: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.glass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.4 },
  value: { minWidth: 36, alignItems: 'center' },
})
