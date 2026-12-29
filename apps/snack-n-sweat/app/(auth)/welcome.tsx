import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import GlowBackground from '@/components/shell/GlowBackground'
import Logomark from '@/components/shell/Logomark'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import { useFarewell } from '@/lib/account'
import { colors, spacing } from '@/theme'

// Signed out (mockup 01, Welcome): the scaffold's ground and glow, with no header.
export default function Welcome() {
  const { top, bottom } = useSafeAreaInsets()
  const farewell = useFarewell((f) => f.message)
  // Said once: leaving Welcome clears it.
  useEffect(() => () => useFarewell.setState({ message: null }), [])
  return (
    <LinearGradient colors={[colors.bgDeep, colors.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fill}>
      <GlowBackground />
      <View style={[styles.screen, { paddingTop: top, paddingBottom: bottom + spacing.md }]}>
        <View style={styles.top}>
          <Logomark />
          <AppText size="2xl" weight="black" accessibilityRole="header">Snack n Sweat</AppText>
          <AppText color="inkDim" style={styles.center}>Track food, workouts, weight and water for yourself.</AppText>
        </View>
        <View style={styles.actions}>
          {farewell && <AppText size="sm" weight="bold" color="success" style={styles.center} accessibilityLiveRegion="polite">{farewell}</AppText>}
          <Button label="Create account" onPress={() => router.push('/sign-up')} />
          <Button label="I have an account" variant="secondary" onPress={() => router.push('/sign-in')} />
          <AppText size="xs" color="inkDim" style={styles.center}>
            A separate account from Save n Spend ·{' '}
            <AppText size="xs" weight="bold" color="primary" onPress={() => router.push('/privacy-policy')} accessibilityRole="link">Privacy policy</AppText>
          </AppText>
        </View>
      </View>
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: { flex: 1, paddingHorizontal: 20, justifyContent: 'space-between' },
  top: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  center: { textAlign: 'center' },
  actions: { gap: spacing.md },
})
