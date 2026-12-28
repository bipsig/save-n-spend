import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import WeightChart from '@/components/progress/WeightChart'
import StatusStrip from '@/components/shell/StatusStrip'
import TabHeader from '@/components/shell/TabHeader'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import SegmentedControl from '@/components/ui/SegmentedControl'
import StatTile from '@/components/ui/StatTile'
import type { WeightRange, WeightsReply } from '@snack-n-sweat/types'
import { formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { rangeFor, RANGES, toTargetText, trendStats, weightSummary } from '@/lib/progress/weightTrend'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { dayHeading } from '@/lib/today'
import { useConnectivity } from '@/store/connectivity'
import { useSettings } from '@/store/settings'
import { caps, radius, spacing, useColors } from '@/theme'

// Progress (design 2.7, mockup 07): the weight trend over a range, three tiles in words, and
// the entries. One tooltip, owned here: a tap outside the chart or a new range closes it.
export default function Progress() {
  const c = useColors()
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const [range, setRange] = useState<WeightRange>('3m')
  const [active, setActive] = useState<number | null>(null)
  const { data, loading, error, refetch, fromCache } = useApiQuery<WeightsReply>(`/weights?range=${range}`)
  const items = data?.items ?? []
  const targetG = data?.targetG ?? null
  const stats = trendStats(items, targetG)
  const newestFirst = [...items].reverse()
  const close = () => active !== null && setActive(null)
  const peek = () => masked && useSettings.getState().peek()

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <Pressable onPress={close} accessible={false} style={styles.gap}>
          <TabHeader title="Progress" overline="Weight" />
          <StatusStrip fromCache={fromCache} />
          <SegmentedControl
            segments={RANGES.map((r) => ({ key: r.key, label: r.label, accessibilityLabel: r.accessibilityLabel }))}
            value={range}
            onChange={(r) => {
              setActive(null)
              setRange(r)
            }}
            size="sm"
            accessibilityLabel="Range"
          />
          {error && !data && (
            <>
              <AppText size="sm" weight="bold" color="danger">{error}</AppText>
              <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />
            </>
          )}
          {loading && !data && <AppText size="sm" color="inkDim">Loading weights...</AppText>}
          {data && items.length === 0 && (
            <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
              <AppText size="sm" weight="bold">No weights in this range</AppText>
              <AppText size="xs" color="gray700">Add one a day and the trend shows here.</AppText>
            </View>
          )}
          {items.length > 0 && (
            <>
              <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
                <WeightChart
                  items={items}
                  targetG={targetG}
                  masked={masked}
                  activeIndex={active}
                  onScrub={setActive}
                  summary={weightSummary(items, range, masked)}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile label="Now" value={formatHealth(stats.latestG as number, 'weight')} onPress={masked ? peek : undefined} accessibilityLabel={masked ? `Now, ${HIDDEN_LABEL}` : undefined} />
                <StatTile
                  label={rangeFor(range).since}
                  value={stats.changeG === null ? '—' : formatHealth(stats.changeG, 'weightChange')}
                  onPress={masked ? peek : undefined}
                  accessibilityLabel={masked ? `${rangeFor(range).since}, ${HIDDEN_LABEL}` : stats.changeG === null ? `${rangeFor(range).since}, one entry so far` : undefined}
                />
                <StatTile
                  label="To target"
                  value={stats.toTargetG === null ? 'No target' : toTargetText(stats.toTargetG, masked)}
                  onPress={stats.toTargetG === null && !paused ? () => router.push('/goals') : masked ? peek : undefined}
                  accessibilityLabel={masked && stats.toTargetG !== null ? `To target, ${HIDDEN_LABEL}` : undefined}
                />
              </View>
            </>
          )}
          {!paused && <Button label="Add weight" variant="secondary" icon="weight" onPress={() => router.push('/add-weight')} />}
          {newestFirst.length > 0 && (
            <>
              <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]} accessibilityRole="header">Entries</AppText>
              <View style={[styles.card, styles.list, { backgroundColor: c.card, borderColor: c.line }]}>
                {newestFirst.map((w) => (
                  <View key={w.day} style={styles.row} accessible accessibilityLabel={`${dayHeading(w.day)}, ${masked ? HIDDEN_LABEL : formatHealth(w.weightG, 'weight')}`}>
                    <AppText size="sm" style={styles.flex}>{dayHeading(w.day)}</AppText>
                    <AppText size="sm" weight="black">{formatHealth(w.weightG, 'weight')}</AppText>
                  </View>
                ))}
              </View>
            </>
          )}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.xl, paddingTop: spacing.md, paddingBottom: 120 },
  gap: { gap: spacing.lg },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.xs },
  list: { paddingVertical: spacing.sm },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  caps: { textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
})
