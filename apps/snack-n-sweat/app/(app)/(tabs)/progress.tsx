import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import StatusStrip from '@/components/shell/StatusStrip'
import TabHeader from '@/components/shell/TabHeader'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import { router } from 'expo-router'
import { useConnectivity } from '@/store/connectivity'
import type { WeightsReply } from '@snack-n-sweat/types'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { dayHeading } from '@/lib/today'
import { radius, spacing, useColors } from '@/theme'

// Weight entries, newest first. The chart comes after M1 (SNW-23).
export default function Progress() {
  const c = useColors()
  usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const { data, error, fromCache } = useApiQuery<WeightsReply>('/weights?range=3m')
  const items = [...(data?.items ?? [])].reverse()
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <TabHeader title="Progress" overline="Weight, last 3 months" />
        <StatusStrip fromCache={fromCache} />
        {!paused && <Button label="Add weight" variant="secondary" icon="weight" onPress={() => router.push('/add-weight')} />}
        {error && !data && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
        {data && items.length === 0 && <AppText size="sm" color="gray700">No weights yet.</AppText>}
        {items.length > 0 && (
          <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
            {items.map((w) => (
              <View key={w.day} style={styles.row}>
                <AppText size="sm" style={styles.flex}>{dayHeading(w.day)}</AppText>
                <AppText size="sm" weight="black">{formatHealth(w.weightG, 'weight')}</AppText>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.lg, paddingBottom: 120 },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
})
