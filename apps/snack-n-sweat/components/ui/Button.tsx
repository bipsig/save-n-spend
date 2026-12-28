import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import type { PressableProps } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { AppText } from './AppText'
import Icon from './Icon'
import type { IconName } from '@/lib/icons'
import { haptics } from '@/lib/haptics'
import { colors, gradients, radius, spacing } from '@/theme'
import type { ColorToken, FontSizeToken, GradientToken } from '@/theme'

type Variant = 'primary' | 'success' | 'secondary' | 'ghost' | 'danger' | 'dangerGhost'
type Size = 'sm' | 'md' | 'lg'

type Props = PressableProps & {
  /** False when the handler buzzes something of its own; a toast already has its haptic. */
  haptic?: boolean
  label: string
  variant?: Variant
  size?: Size
  loading?: boolean
  /** A small glowing gradient pill (header actions). */
  pill?: boolean
  icon?: IconName
  /** A second line under the label, read after it ("Needs a connection"). */
  hint?: string
  onPress?: () => void
}

type VariantStyle = { background: ColorToken; text: ColorToken; border?: ColorToken }

const variantStyles: Record<Variant, VariantStyle> = {
  primary: { background: 'primary', text: 'surface' },
  success: { background: 'success', text: 'surface' },
  secondary: { background: 'surface2', text: 'ink', border: 'line' },
  ghost: { background: 'surface2', text: 'primary' },
  danger: { background: 'danger', text: 'surface' },
  // Glass fill, red text and hairline: a destructive action that isn't the confirm.
  dangerGhost: { background: 'surface2', text: 'danger', border: 'danger' },
}

const sizeStyles: Record<Size, { paddingVertical: number; paddingHorizontal: number; fontSize: FontSizeToken }> = {
  sm: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, fontSize: 'sm' },
  md: { paddingVertical: spacing.lg, paddingHorizontal: spacing.xl, fontSize: 'md' },
  lg: { paddingVertical: 20, paddingHorizontal: spacing.xl, fontSize: 'lg' },
}

// Confirm actions are a gradient with a glow, never a flat fill.
const GRADIENT_BY_VARIANT: Partial<Record<Variant, GradientToken>> = {
  primary: 'brand',
  success: 'health',
  danger: 'danger',
}
const GLOW_BY_VARIANT: Partial<Record<Variant, string>> = {
  primary: colors.glow,
  success: colors.successDeep,
  danger: colors.dangerDeep,
}

// Shallower than PressableScale's 0.97: a full-width CTA would read as shrinking.
const PRESSED_SCALE = 0.98
const SPRING = { damping: 18, stiffness: 320, mass: 0.4 } as const

// A gradient CTA gets the heavier tick; a ghost or secondary is usually a Cancel.
const FEEL_BY_VARIANT: Record<Variant, () => void> = {
  primary: haptics.press,
  success: haptics.press,
  danger: haptics.press,
  secondary: haptics.tap,
  ghost: haptics.tap,
  dangerGhost: haptics.tap,
}

// Save n Spend's CTA, in Snack n Sweat's colours.
const Button = ({
  label,
  variant = 'primary',
  size = 'md',
  loading = false,
  pill = false,
  icon,
  hint,
  disabled,
  haptic = true,
  onPress,
  ...rest
}: Props) => {
  const v = variantStyles[variant]
  const s = pill ? { paddingVertical: 9, paddingHorizontal: spacing.lg, fontSize: 'sm' as FontSizeToken } : sizeStyles[size]
  const isDisabled = !!disabled || loading
  const gradientToken = GRADIENT_BY_VARIANT[variant]
  const shape = pill ? styles.pill : styles.base

  // On the UI thread, so the squeeze holds while the press handler is busy.
  const scale = useSharedValue(1)
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))

  return (
    // The glow lives on this outer layer: a view can't both clip its gradient and cast a shadow.
    <Animated.View
      style={[
        pill ? styles.pillWrap : styles.wrap,
        gradientToken && !isDisabled && {
          ...styles.glow,
          shadowColor: GLOW_BY_VARIANT[variant] ?? colors.glow,
          backgroundColor: colors[v.background],
        },
        isDisabled && styles.disabled,
        pressStyle,
      ]}
    >
      <Pressable
        onPress={onPress}
        onPressIn={() => {
          scale.value = withSpring(PRESSED_SCALE, SPRING)
          if (haptic) FEEL_BY_VARIANT[variant]()
        }}
        onPressOut={() => {
          scale.value = withSpring(1, SPRING)
        }}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={hint ? `${label}. ${hint}` : label}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        style={[
          shape,
          {
            backgroundColor: gradientToken ? 'transparent' : colors[v.background],
            borderColor: v.border ? colors[v.border] : 'transparent',
            borderWidth: v.border ? 1 : 0,
            paddingVertical: s.paddingVertical,
            paddingHorizontal: s.paddingHorizontal,
          },
        ]}
        {...rest}
      >
        {gradientToken && (
          <LinearGradient
            colors={[...gradients[gradientToken]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={[StyleSheet.absoluteFill, shape]}
            pointerEvents="none"
          />
        )}
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator color={colors[v.text]} />
          ) : (
            <>
              {icon && <Icon name={icon} size={pill ? 17 : 21} color={v.text} />}
              {/* Shrinks rather than wraps: footers carry labels like "Save lunch · 1,420 kcal". */}
              <AppText weight="bold" size={s.fontSize} color={v.text} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {label}
              </AppText>
            </>
          )}
        </View>
        {hint && !loading && (
          <AppText size="xs" weight="semibold" color={v.text} style={styles.hint}>
            {hint}
          </AppText>
        )}
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.md },
  pillWrap: { borderRadius: radius.full, alignSelf: 'flex-start' },
  base: { borderRadius: radius.md, overflow: 'hidden' },
  pill: { borderRadius: radius.full },
  disabled: { opacity: 0.45 },
  glow: {
    shadowOpacity: 0.6,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  hint: { textAlign: 'center', marginTop: 2, opacity: 0.8 },
})

export default Button
