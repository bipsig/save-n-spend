import { useId, useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import type { TextInputProps } from 'react-native'
import { AppText } from './AppText'
import Caps from './Caps'
import KeyboardDoneBar from './KeyboardDoneBar'
import { colors, fontSize, spacing } from '@/theme'

type Size = 'sm' | 'md' | 'lg'

type Props = TextInputProps & {
  label?: string
  error?: string
  size?: Size
  /** Swap the field, e.g. gorhom's BottomSheetTextInput inside a sheet. */
  InputComponent?: React.ComponentType<TextInputProps>
  /** Pinned to the right inside the field (a password eye). */
  rightSlot?: React.ReactNode
  /** Pinned to the left inside the field (a search glyph). Snack n Sweat only. */
  leftSlot?: React.ReactNode
}

const sizeStyles: Record<Size, { paddingVertical: number; fontSize: number }> = {
  sm: { paddingVertical: spacing.sm, fontSize: fontSize.sm },
  md: { paddingVertical: spacing.md, fontSize: fontSize.md },
  lg: { paddingVertical: spacing.lg, fontSize: fontSize.lg },
}

const Input = ({
  label,
  error,
  size = 'md',
  style,
  InputComponent = TextInput,
  rightSlot,
  leftSlot,
  inputAccessoryViewID,
  ...rest
}: Props) => {
  const [focused, setFocused] = useState(false)
  // Every field gets its own keyboard Done strip, unless the caller hands in an accessory of its own.
  const doneBarId = `snw-keyboard-done-${useId()}`
  const s = sizeStyles[size]
  const borderColor = error ? colors.danger : focused ? colors.primary : colors.line

  return (
    <View style={styles.wrapper}>
      {label && <Caps>{label}</Caps>}
      <View style={styles.field}>
        <InputComponent
          placeholderTextColor={colors.gray400}
          accessibilityLabel={label}
          inputAccessoryViewID={inputAccessoryViewID ?? doneBarId}
          {...rest}
          style={[
            styles.input,
            { borderColor, paddingVertical: s.paddingVertical, fontSize: s.fontSize },
            rightSlot ? styles.inputWithSlot : null,
            leftSlot ? styles.inputWithLeftSlot : null,
            style,
          ]}
          onFocus={(e) => {
            setFocused(true)
            rest.onFocus?.(e)
          }}
          onBlur={(e) => {
            setFocused(false)
            rest.onBlur?.(e)
          }}
        />
        {leftSlot ? <View style={styles.leftSlot} pointerEvents="none">{leftSlot}</View> : null}
        {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
        {/* After the field: the bar looks for it when it mounts. */}
        {inputAccessoryViewID ? null : <KeyboardDoneBar nativeID={doneBarId} />}
      </View>
      {error && <AppText size="xs" weight="bold" color="danger">{error}</AppText>}
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.sm, width: '100%' },
  // Radius 16, a faint warm-white fill, hairline border.
  input: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
    fontWeight: '600',
    color: colors.ink,
    backgroundColor: 'rgba(255,220,200,0.07)',
  },
  // Around just the field, so rightSlot centres on the input, not the label and error.
  field: { position: 'relative', justifyContent: 'center' },
  inputWithSlot: { paddingRight: 46 },
  rightSlot: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
  inputWithLeftSlot: { paddingLeft: 44 },
  leftSlot: { position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' },
})

export default Input
