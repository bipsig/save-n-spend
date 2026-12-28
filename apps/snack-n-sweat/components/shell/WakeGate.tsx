import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import { boot } from '@/lib/boot'
import { useSession } from '@/store/session'
import { useWake } from '@/store/wake'
import { gradients, radius, spacing, useColors } from '@/theme'

const retry = async () => {
  await useWake.getState().retry()
  await boot()
}

// Holds the app until the server has answered and the session is known (mockup 01, Launch).
// `probing` paints only the ground, so a warm server never flashes this screen.
export default function WakeGate({ children }: { children: React.ReactNode }) {
  const c = useColors()
  const phase = useWake((s) => s.phase)
  const status = useSession((s) => s.status)
  // Paused with a saved session: the app opens on saved copies and says it is paused (design 2.1).
  if ((phase === 'awake' && status !== 'loading') || (phase === 'paused' && status === 'authed')) return <>{children}</>

  const quiet = phase === 'probing' || phase === 'awake'
  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      {!quiet && (
        <View style={styles.middle} accessibilityLiveRegion="polite">
          <LinearGradient colors={[...gradients.brand]} style={styles.mark}>
            <Icon name="streak" size={34} color="onBrand" />
          </LinearGradient>
          <AppText size="xl" weight="black">Snack n Sweat</AppText>
          <AppText size="sm" color="inkDim">Food, workouts, weight and water</AppText>
          {phase === 'waking' ? (
            <>
              <View style={styles.row}>
                <ActivityIndicator color={c.primary} />
                <AppText size="sm" weight="bold" color="inkSecondary">Waking the server...</AppText>
              </View>
              <AppText size="xs" color="inkDim" style={styles.note}>
                The free server sleeps when nobody uses it; the first open can take about 30 seconds.
              </AppText>
            </>
          ) : (
            <>
              <AppText size="sm" weight="bold" color="inkSecondary" style={styles.note}>
                {phase === 'paused'
                  ? 'Snack n Sweat is paused. Your entries are safe and will be back soon.'
                  : "Can't reach Snack n Sweat. Check your connection and try again."}
              </AppText>
              <View style={styles.cta}>
                <Button label="Try again" onPress={() => void retry()} />
              </View>
            </>
          )}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', padding: spacing.xl },
  middle: { alignItems: 'center', gap: spacing.sm },
  mark: { width: 76, height: 76, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xl },
  note: { textAlign: 'center', maxWidth: 280 },
  cta: { alignSelf: 'stretch', marginTop: spacing.xl },
})
