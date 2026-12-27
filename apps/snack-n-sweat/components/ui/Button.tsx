import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import type { PressableProps } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { AppText } from './AppText'
import Icon from './Icon'
import type { IconName } from '@/lib/icons'
import { haptics } from '@/lib/haptics'
import { gradients, radius, spacing, useColors } from '@/theme'
import type { ColorToken, FontSizeToken, GradientToken } from '@/theme'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

type Props = PressableProps & {
  label: string
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: IconName
  /** False when the handler buzzes something of its own. */
  haptic?: boolean
  onPress?: () => void
}

const TEXT: Record<Variant, ColorToken> = {
  primary: 'onBrand',
  secondary: 'ink',
  ghost: 'primary',
  danger: 'onBrand',
}
const GRADIENT: Partial<Record<Variant, GradientToken>> = { primary: 'brand', danger: 'danger' }

const SIZE: Record<Size, { padV: number; padH: number; text: FontSizeToken }> = {
  sm: { padV: spacing.sm, padH: spacing.md, text: 'sm' },
  md: { padV: spacing.lg, padH: spacing.xl, text: 'md' },
  lg: { padV: 20, padH: spacing.xl, text: 'lg' },
}

const PRESSED_SCALE = 0.98
const SPRING = { damping: 18, stiffness: 320, mass: 0.4 } as const

// The app's CTA, in Save n Spend's API: a gradient with a glow for the main action,
// a quiet filled or ghost button for the rest.
const Button = ({
  label,
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  haptic = true,
  disabled,
  onPress,
  ...rest
}: Props) => {
  const c = useColors()
  const s = SIZE[size]
  const gradient = GRADIENT[variant]
  const isDisabled = !!disabled || loading
  const scale = useSharedValue(1)
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const textColor = TEXT[variant]

  return (
    // The glow lives on this outer layer: a view can't both clip its gradient and cast a shadow.
    <Animated.View
      style={[
        styles.wrap,
        gradient && !isDisabled && { ...styles.glow, shadowColor: c.glow, backgroundColor: c.brandDeep },
        isDisabled && styles.disabled,
        pressStyle,
      ]}
    >
      <Pressable
        onPress={onPress}
        onPressIn={() => {
          scale.value = withSpring(PRESSED_SCALE, SPRING)
          if (haptic) (gradient ? haptics.press : haptics.tap)()
        }}
        onPressOut={() => {
          scale.value = withSpring(1, SPRING)
        }}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        style={[
          styles.base,
          {
            backgroundColor: gradient ? 'transparent' : variant === 'ghost' ? c.primarySoft : c.surface2,
            borderColor: variant === 'secondary' ? c.line : 'transparent',
            borderWidth: variant === 'secondary' ? 1 : 0,
            paddingVertical: s.padV,
            paddingHorizontal: s.padH,
          },
        ]}
        {...rest}
      >
        {gradient && (
          <LinearGradient
            colors={[...gradients[gradient]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={[StyleSheet.absoluteFill, styles.base]}
            pointerEvents="none"
          />
        )}
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator color={c[textColor]} />
          ) : (
            <>
              {icon && <Icon name={icon} size={20} color={textColor} />}
              <AppText weight="bold" size={s.text} color={textColor} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {label}
              </AppText>
            </>
          )}
        </View>
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.md },
  base: { borderRadius: radius.md, overflow: 'hidden' },
  disabled: { opacity: 0.45 },
  glow: {
    shadowOpacity: 0.32,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
})

export default Button
