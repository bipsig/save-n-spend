import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import WeightChart from '@/components/progress/WeightChart'
import WeekRow, { AllWeeksRow } from '@/components/review/WeekRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import SectionHeader from '@/components/ui/SectionHeader'
import SegmentedControl from '@/components/ui/SegmentedControl'
import StatTile from '@/components/ui/StatTile'
import type { WeightRange, WeightsReply } from '@snack-n-sweat/types'
import { formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { rangeFor, RANGES, toTargetText, trendStats, weightSummary } from '@/lib/progress/weightTrend'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { dayHeading } from '@/lib/today'
import { dayMonth, mondayOf, todayIn } from '@/lib/days'
import { pastWeeks } from '@/lib/weekReview'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { colors, spacing } from '@/theme'

// Progress (design 2.7, mockup 07): the weight trend over a range, three tiles in words, and
// the entries. One tooltip, owned here: a tap outside the chart or a new range closes it.
export default function Progress() {
  const user = useSession((s) => s.user)
  const timeZone = user?.timeZone ?? 'Asia/Kolkata'
  const today = todayIn(timeZone)
  // Weekly reviews (SNW-66): the last three closed weeks, dates only, then All weeks.
  const sinceDay = user ? todayIn(timeZone, new Date(user.since)) : null
  const weeks = sinceDay ? pastWeeks(today, sinceDay) : []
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

  const latest = items[items.length - 1]
  return (
    <ScreenScaffold
      title="Progress"
      subtitle={`Weight, ${rangeFor(range).words}`}
      strip={<StatusStrip fromCache={fromCache} />}
      onRefresh={refetch}
      actions={paused ? [] : [{ kind: 'new', label: 'Add weight', onPress: () => router.push('/add-weight') }]}
    >
      <Pressable onPress={close} accessible={false} style={styles.gap}>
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
          <Card style={styles.card}>
            <AppText size="sm" weight="bold">No weights in this range</AppText>
            <AppText size="xs" color="inkDim">Add one a day and the trend shows here.</AppText>
          </Card>
        )}
        {items.length > 0 && (
          <>
            <Card style={styles.card}>
              <WeightChart
                items={items}
                targetG={targetG}
                masked={masked}
                activeIndex={active}
                onScrub={setActive}
                summary={weightSummary(items, range, masked)}
              />
            </Card>
            <View style={styles.tiles}>
              <StatTile label="Now" value={formatHealth(stats.latestG as number, 'weight')} sub={latest.day === today ? 'today' : 'latest'} onPress={masked ? peek : undefined} accessibilityLabel={masked ? `Now, ${HIDDEN_LABEL}` : undefined} />
              <StatTile
                label={rangeFor(range).since}
                value={stats.changeG === null ? '—' : formatHealth(stats.changeG, 'weightChange')}
                sub={stats.changeG === null ? undefined : `from ${formatHealth(items[0].weightG, 'weight')}`}
                onPress={masked ? peek : undefined}
                accessibilityLabel={masked ? `${rangeFor(range).since}, ${HIDDEN_LABEL}` : stats.changeG === null ? `${rangeFor(range).since}, one entry so far` : undefined}
              />
              <StatTile
                label="To target"
                value={stats.toTargetG === null ? 'No target' : toTargetText(stats.toTargetG, masked)}
                sub={targetG === null ? 'set one in Goals' : formatHealth(targetG, 'weight')}
                onPress={stats.toTargetG === null && !paused ? () => router.push('/goals') : masked ? peek : undefined}
                accessibilityLabel={masked && stats.toTargetG !== null ? `To target, ${HIDDEN_LABEL}` : undefined}
              />
            </View>
          </>
        )}
        {weeks.length > 0 && sinceDay && (
          <>
            <SectionHeader label="Weekly reviews" />
            <Card padded={false}>
              {weeks.slice(0, RECENT_WEEKS).map((start, i) => <WeekRow key={start} start={start} today={today} first={i === 0} />)}
              <AllWeeksRow since={dayMonth(mondayOf(sinceDay))} />
            </Card>
          </>
        )}
        {newestFirst.length > 0 && (
          <>
            <SectionHeader label="Entries" />
            <Card padded={false}>
              {newestFirst.map((w, i) => (
                <View key={w.day} style={[styles.row, i > 0 && styles.divider]} accessible accessibilityLabel={`${dayHeading(w.day)}, ${masked ? HIDDEN_LABEL : formatHealth(w.weightG, 'weight')}`}>
                  <AppText size="sm" weight="bold" style={styles.flex}>{dayHeading(w.day)}</AppText>
                  <AppText size="sm" weight="black">{formatHealth(w.weightG, 'weight')}</AppText>
                </View>
              ))}
            </Card>
          </>
        )}
      </Pressable>
    </ScreenScaffold>
  )
}

const RECENT_WEEKS = 3

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.lg },
  card: { gap: spacing.xs },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
})
