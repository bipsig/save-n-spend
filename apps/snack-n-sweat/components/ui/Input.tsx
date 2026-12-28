import { useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import type { TextInputProps } from 'react-native'
import { AppText } from './AppText'
import { caps, fontSize, spacing, useColors } from '@/theme'

type Size = 'sm' | 'md' | 'lg'

type Props = TextInputProps & {
  label?: string
  error?: string
  size?: Size
  /** Swap the field, e.g. gorhom's BottomSheetTextInput inside a sheet. */
  InputComponent?: React.ComponentType<TextInputProps>
  /** Pinned to the right inside the field (a password eye). */
  rightSlot?: React.ReactNode
}

const SIZE: Record<Size, { padV: number; text: number }> = {
  sm: { padV: spacing.sm, text: fontSize.sm },
  md: { padV: spacing.md, text: fontSize.md },
  lg: { padV: spacing.lg, text: fontSize.lg },
}

const Input = ({ label, error, size = 'md', style, InputComponent = TextInput, rightSlot, ...rest }: Props) => {
  const c = useColors()
  const [focused, setFocused] = useState(false)
  const s = SIZE[size]
  const borderColor = error ? c.danger : focused ? c.primary : c.fieldBorder

  return (
    <View style={styles.wrapper}>
      {label && (
        <AppText weight="bold" color="inkDim" style={[styles.caps, caps.md]}>
          {label}
        </AppText>
      )}
      <View style={styles.field}>
        <InputComponent
          placeholderTextColor={c.gray500}
          accessibilityLabel={label}
          {...rest}
          style={[
            styles.input,
            { borderColor, color: c.ink, backgroundColor: c.card, paddingVertical: s.padV, fontSize: s.text },
            rightSlot ? styles.withSlot : null,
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
        {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
      </View>
      {error && (
        <AppText size="xs" weight="bold" color="danger">
          {error}
        </AppText>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.sm, width: '100%' },
  caps: { textTransform: 'uppercase' },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, fontWeight: '600' },
  field: { position: 'relative', justifyContent: 'center' },
  withSlot: { paddingRight: 46 },
  rightSlot: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
})

export default Input
