import { useRef } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { cancelAnimation, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { AppText } from './AppText'
import { haptics } from '@/lib/haptics'
import { radius, spacing, useColors } from '@/theme'

type Props = {
  label: string
  /** Runs once the hold completes. */
  onHeld: () => void
  disabled?: boolean
  holdMs?: number
}

// "Hold to delete": the action runs only after a full hold, so one tap can't erase an account
// (design 2.8). Letting go early cancels it. VoiceOver users get a double-tap action instead.
export default function HoldButton({ label, onHeld, disabled = false, holdMs = 1500 }: Props) {
  const c = useColors()
  const progress = useSharedValue(0)
  const done = useRef(false)
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }))

  const finish = () => {
    if (done.current) return
    done.current = true
    haptics.heavy()
    onHeld()
  }

  return (
    <Pressable
      disabled={disabled}
      onPressIn={() => {
        done.current = false
        haptics.tap()
        progress.value = withTiming(1, { duration: holdMs }, (finished) => {
          if (finished) runOnJS(finish)()
        })
      }}
      onPressOut={() => {
        cancelAnimation(progress)
        if (!done.current) progress.value = withTiming(0, { duration: 150 })
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Hold to confirm"
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={() => !disabled && finish()}
      style={[styles.base, { borderColor: c.danger, opacity: disabled ? 0.45 : 1 }]}
    >
      <Animated.View style={[styles.fill, { backgroundColor: c.dangerSoft }, fill]} />
      <View style={styles.content}>
        <AppText size="md" weight="bold" color="danger">{label}</AppText>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: { borderWidth: 1.5, borderRadius: radius.md, overflow: 'hidden', minHeight: 56, justifyContent: 'center' },
  fill: { ...StyleSheet.absoluteFillObject, right: undefined },
  content: { alignItems: 'center', paddingVertical: spacing.lg },
})
