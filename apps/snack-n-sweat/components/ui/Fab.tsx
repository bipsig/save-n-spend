import { Pressable, StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import Icon from './Icon'
import { haptics } from '@/lib/haptics'
import { colors, fab, gradients, spacing } from '@/theme'

// Deeper than a CTA's 0.98: a small circle needs more travel before the squeeze shows.
const PRESSED_SCALE = 0.9
const SPRING = { damping: 14, stiffness: 300, mass: 0.4 } as const

type Props = {
  onPress: () => void
  /** What VoiceOver says ("Add a meal"). Save n Spend's FAB has one action, so it hard-codes it. */
  label?: string
}

// The one floating action: the glowing brand +. Self-positioning (bottom right, above the safe
// area); drop it into a scaffold's `floating` slot.
export default function Fab({ onPress, label = 'Add a meal' }: Props) {
  const { bottom } = useSafeAreaInsets()
  const scale = useSharedValue(1)
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))

  return (
    // Arrives a beat after the screen: it's the one thing floating over the content.
    <Animated.View entering={FadeIn.delay(120).duration(220)} style={[styles.wrap, { bottom: bottom + spacing.lg }]}>
      {/* The glow on an unclipped layer that squeezes with the button. */}
      <Animated.View style={[styles.glow, pressStyle]}>
        <Pressable
          onPress={onPress}
          onPressIn={() => {
            scale.value = withSpring(PRESSED_SCALE, SPRING)
            haptics.press()
          }}
          onPressOut={() => {
            scale.value = withSpring(1, SPRING)
          }}
          style={styles.fab}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          <LinearGradient
            colors={[...gradients.brand]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={[StyleSheet.absoluteFill, styles.round]}
            pointerEvents="none"
          />
          <Icon name="add" size={26} color="surface" />
        </Pressable>
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', right: fab.right },
  glow: {
    borderRadius: fab.size / 2,
    backgroundColor: colors.brandDeep,
    shadowColor: colors.glow,
    shadowOpacity: 0.55,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  fab: { width: fab.size, height: fab.size, borderRadius: fab.size / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  round: { borderRadius: fab.size / 2 },
})
