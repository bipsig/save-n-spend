import { useEffect, useRef, useState } from 'react'
import { Animated, Pressable, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from './AppText'
import Icon from './Icon'
import type { IconName } from '@/lib/icons'
import { haptics } from '@/lib/haptics'
import { colors, gradients, radius, spacing, withAlpha } from '@/theme'

type Props = {
  label: string
  /** Shown while the finger is down, in place of `label`. */
  holdingLabel?: string
  icon?: IconName
  durationMs?: number
  loading?: boolean
  disabled?: boolean
  /** What the hold does, for VoiceOver ("Delete account"); the visible label is the gesture. */
  accessibilityLabel?: string
  /** A second line under the label, read after it. */
  hint?: string
  onComplete?: () => void
  /** Snack n Sweat's older names for `onComplete` and `durationMs`. */
  onHeld?: () => void
  holdMs?: number
}

// The one action that outranks a tap (Delete account): a second or so during which the
// consequence stays on screen and letting go is still free. A red bar sweeps across.
export default function HoldButton({
  label,
  holdingLabel,
  icon,
  durationMs,
  holdMs,
  loading = false,
  disabled = false,
  accessibilityLabel,
  hint,
  onComplete,
  onHeld,
}: Props) {
  const duration = durationMs ?? holdMs ?? 1500
  const complete = () => (onComplete ?? onHeld)?.()
  const progress = useRef(new Animated.Value(0)).current
  const [holding, setHolding] = useState(false)
  // Only the callback matching the current press counts, never a stale animation's.
  const attempt = useRef(0)
  // Progress ticks, cleared on release so a cancelled hold stops buzzing at once.
  const ticks = useRef<ReturnType<typeof setTimeout>[]>([])

  const clearTicks = () => {
    ticks.current.forEach(clearTimeout)
    ticks.current = []
  }

  useEffect(() => () => {
    progress.stopAnimation()
    clearTicks()
  }, [progress])

  const start = () => {
    if (disabled || loading) return
    const id = ++attempt.current
    setHolding(true)
    progress.setValue(0)
    // Two ticks on the way and a heavy one at the end: a countdown you can feel.
    haptics.tap()
    clearTicks()
    ticks.current = [0.4, 0.75].map((at) => setTimeout(() => haptics.tap(), duration * at))
    Animated.timing(progress, { toValue: 1, duration, useNativeDriver: false }).start(({ finished }) => {
      if (finished && id === attempt.current) {
        clearTicks()
        haptics.heavy()
        setHolding(false)
        complete()
      }
    })
  }

  // Released early: rewind, so the button visibly gives the progress back.
  const cancel = () => {
    attempt.current += 1
    clearTicks()
    setHolding(false)
    Animated.timing(progress, { toValue: 0, duration: 180, useNativeDriver: false }).start()
  }

  const fillWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] })
  const name = hint ? `${accessibilityLabel ?? label}. ${hint}` : accessibilityLabel ?? label
  // VoiceOver: the hold stays available, and a named action completes it.
  const onAccessibilityAction = (e: { nativeEvent: { actionName: string } }) => {
    if (e.nativeEvent.actionName !== 'confirm' || disabled || loading) return
    haptics.heavy()
    complete()
  }

  return (
    <View style={[styles.wrap, disabled && styles.disabled]}>
      <Pressable
        onPressIn={start}
        onPressOut={cancel}
        disabled={disabled || loading}
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityHint="Double-tap and hold to confirm"
        accessibilityState={{ disabled: disabled || loading, busy: loading }}
        accessibilityActions={[{ name: 'confirm', label: name }]}
        onAccessibilityAction={onAccessibilityAction}
        style={styles.surface}
      >
        <Animated.View style={[styles.fill, { width: fillWidth }]}>
          <LinearGradient colors={[...gradients.danger]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={styles.content}>
          {icon && <Icon name={icon} size={19} color="danger" />}
          <AppText weight="bold" size="md" color={holding ? 'surface' : 'danger'}>
            {holding ? holdingLabel ?? 'Keep holding…' : label}
          </AppText>
        </View>
        {hint && !loading && (
          <AppText size="xs" weight="semibold" color="danger" style={styles.hint}>
            {hint}
          </AppText>
        )}
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.md },
  disabled: { opacity: 0.45 },
  surface: {
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: withAlpha(colors.danger, 0.1),
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  hint: { textAlign: 'center', marginTop: 2, opacity: 0.8 },
})
