import { forwardRef } from 'react'
import { InputAccessoryView, Keyboard, Platform, StyleSheet, TextInput, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import PressableScale from '@/components/ui/PressableScale'
import type { SetField as Field } from '@/lib/workout/exercises'
import { colors, fontSize, spacing, withAlpha } from '@/theme'

type Props = {
  /** Unique on the screen: the keyboard bar finds its field by it. */
  id: string
  field: Field
  value: string
  onChangeText: (text: string) => void
  onBlur?: () => void
  /** What VoiceOver reads: "Set 2, weight, kilograms each". */
  label: string
  /** The keyboard bar's middle: "Set 3 · reps". */
  barLabel: string
  onPrev?: () => void
  onNext?: () => void
}

const KEYBOARD: Record<Field, 'decimal-pad' | 'number-pad' | 'numbers-and-punctuation'> = {
  kg: 'decimal-pad',
  added: 'decimal-pad',
  reps: 'number-pad',
  // A colon for m:ss.
  time: 'numbers-and-punctuation',
}

const PLACEHOLDER: Record<Field, string> = { kg: 'kg', added: '+kg', reps: 'reps', time: 'm:ss' }

// One number in a set row (SNW-120 7.2, option A): at least 64 × 44 pt, the pad that fits the
// figure, and a bar over the keyboard that walks kg → reps → the next set. Its own bar, mounted
// after it, as KeyboardDoneBar explains.
const SetField = forwardRef<TextInput, Props>(({ id, field, value, onChangeText, onBlur, label, barLabel, onPrev, onNext }, ref) => {
  const bar = `snw-set-${id}`
  return (
    <View style={styles.cell}>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        keyboardType={KEYBOARD[field]}
        returnKeyType={onNext ? 'next' : 'done'}
        onSubmitEditing={() => (onNext ? onNext() : Keyboard.dismiss())}
        submitBehavior={onNext ? 'submit' : 'blurAndSubmit'}
        selectTextOnFocus
        maxLength={field === 'time' ? 8 : 7}
        placeholder={PLACEHOLDER[field]}
        placeholderTextColor={colors.gray400}
        accessibilityLabel={label}
        inputAccessoryViewID={bar}
        maxFontSizeMultiplier={2}
        style={styles.input}
      />
      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID={bar} backgroundColor="transparent">
          <View style={styles.bar}>
            <PressableScale onPress={onPrev} disabled={!onPrev} scaleTo={0.92} hitSlop={10} accessibilityRole="button" accessibilityLabel="Previous field" style={[styles.barButton, !onPrev && styles.off]}>
              <AppText size="sm" weight="bold" color="primary" maxFontSizeMultiplier={1.4}>‹ Back</AppText>
            </PressableScale>
            <AppText size="xs" color="inkDim" style={styles.barLabel} numberOfLines={1} maxFontSizeMultiplier={1.4}>{barLabel}</AppText>
            {onNext ? (
              <PressableScale onPress={onNext} scaleTo={0.92} hitSlop={10} accessibilityRole="button" accessibilityLabel="Next field" style={styles.barButton}>
                <AppText size="sm" weight="bold" color="primary" maxFontSizeMultiplier={1.4}>Next ›</AppText>
              </PressableScale>
            ) : null}
            <PressableScale onPress={() => Keyboard.dismiss()} scaleTo={0.92} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close keyboard" style={styles.barButton}>
              <AppText size="sm" weight="bold" color="primary" maxFontSizeMultiplier={1.4}>Done</AppText>
            </PressableScale>
          </View>
        </InputAccessoryView>
      )}
    </View>
  )
})

SetField.displayName = 'SetField'

const styles = StyleSheet.create({
  cell: { flex: 1, minWidth: 64 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 14,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    textAlign: 'center',
    fontSize: fontSize.md,
    fontWeight: '800',
    color: colors.ink,
    backgroundColor: 'rgba(255,220,200,0.07)',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: withAlpha(colors.sheetBottom, 0.96),
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  barButton: { paddingHorizontal: spacing.xs, paddingVertical: 4 },
  barLabel: { flex: 1, textAlign: 'center' },
  off: { opacity: 0.35 },
})

export default SetField
