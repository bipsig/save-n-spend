import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { router } from 'expo-router'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import { useFarewell } from '@/lib/account'
import { gradients, radius, spacing, useColors } from '@/theme'

// Signed out (mockup 01, Welcome).
export default function Welcome() {
  const c = useColors()
  const farewell = useFarewell((f) => f.message)
  // Said once: leaving Welcome clears it.
  useEffect(() => () => useFarewell.setState({ message: null }), [])
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
      <View style={styles.top}>
        <LinearGradient colors={[...gradients.brand]} style={styles.mark}>
          <Icon name="streak" size={34} color="onBrand" />
        </LinearGradient>
        <AppText size="xl" weight="black" accessibilityRole="header">Snack n Sweat</AppText>
        <AppText size="sm" color="gray700" style={styles.center}>Track food, workouts, weight and water for yourself.</AppText>
      </View>
      <View style={styles.actions}>
        {farewell && <AppText size="sm" weight="bold" color="success" style={styles.center} accessibilityLiveRegion="polite">{farewell}</AppText>}
        <Button label="Create account" onPress={() => router.push('/sign-up')} />
        <Button label="I have an account" variant="secondary" onPress={() => router.push('/sign-in')} />
        <AppText size="xs" color="inkDim" style={styles.center}>A separate account from Save n Spend.</AppText>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: spacing.xl, justifyContent: 'space-between' },
  top: { alignItems: 'center', gap: spacing.sm, marginTop: spacing['3xl'] },
  mark: { width: 72, height: 72, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  center: { textAlign: 'center' },
  actions: { gap: spacing.md },
})
