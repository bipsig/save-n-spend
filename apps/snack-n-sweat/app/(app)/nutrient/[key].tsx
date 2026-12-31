import { useState } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import type { NutrientDaysReply, NutrientTopReply } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import NutrientChart from '@/components/nutrients/NutrientChart'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import SectionHeader from '@/components/ui/SectionHeader'
import SegmentedControl from '@/components/ui/SegmentedControl'
import StatTile from '@/components/ui/StatTile'
import { firstDayOf } from '@/lib/days'
import { HIDDEN_LABEL, nutrientSpoken, nutrientText, usePrivacyMask } from '@/lib/format/health'
import {
  AVERAGE_HELP, chartDays, chartSummary, countedDays, isNutrientRange, NUTRIENT_RANGES, nutrientAverage, nutrientDaysPath,
  nutrientTopPath, rangeOf, rangeWords, timesText, topAmount, trackedLine, type NutrientRange,
} from '@/lib/nutrients/average'
import { isNutrientKey, midName, NUTRIENT } from '@/lib/nutrients/list'
import { kindOf, targetText, tileLabel, tileSub } from '@/lib/nutrients/targets'
import { stacks } from '@/lib/nutrients/view'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useTodayReply } from '@/lib/query/useTodayReply'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { colors, spacing } from '@/theme'

// A nutrient's page (SNW-67 design 9.3, mockup trend.html): a range, the average a day over the
// fully tracked days with how many, the target, a bar a day, and "Most from" (Q11), the items
// that gave the most: facts about what was eaten, no advice. The figures are the server's.
// One tooltip, owned here: a tap outside the chart or a new range closes it.
export default function NutrientPage() {
  const params = useLocalSearchParams<{ key?: string; range?: string }>()
  const key = isNutrientKey(params.key) ? params.key : null
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const stacked = stacks(useWindowDimensions().fontScale)
  const user = useSession((s) => s.user)
  const timeZone = user?.timeZone ?? 'Asia/Kolkata'
  // The account's today, as Today takes it: the server's day when this phone's date differs.
  const { today } = useTodayReply(timeZone)
  const sinceDay = user ? firstDayOf(user, timeZone) : null
  const [range, setRange] = useState<NutrientRange>(isNutrientRange(params.range) ? params.range : '1m')
  const [active, setActive] = useState<number | null>(null)
  const r = rangeOf(range, today)
  const { data, loading, error, refetch, fromCache } = useApiQuery<NutrientDaysReply>(key ? nutrientDaysPath(r) : null)
  const top = useApiQuery<NutrientTopReply>(key ? nutrientTopPath(key, r) : null)
  const peek = () => masked && useSettings.getState().peek()
  const close = () => active !== null && setActive(null)

  if (!key) {
    return (
      <ScreenScaffold title="Nutrient" back>
        <AppText size="sm" color="inkDim">This nutrient can't be opened.</AppText>
      </ScreenScaffold>
    )
  }
  const info = NUTRIENT[key]
  const days = data?.days ?? []
  const target = data?.targets[key]
  const kind = kindOf(key, data?.targetKinds ?? user?.nutrientTargetKinds)
  const avg = nutrientAverage(days, key, countedDays(r, sinceDay, days))
  const bars = chartDays(days, key, r)
  const avgSpoken = avg.value === null ? 'no tracked days' : masked ? HIDDEN_LABEL : `${nutrientSpoken(avg.value, info, false)} a day`

  return (
    <ScreenScaffold
      title={info.name}
      subtitle="Estimates · from your meals"
      back
      strip={<StatusStrip fromCache={fromCache} />}
      onRefresh={() => Promise.all([refetch(), top.refetch()]).then(() => undefined)}
    >
      <Pressable onPress={close} accessible={false} style={styles.gap}>
        <SegmentedControl
          segments={NUTRIENT_RANGES.map((x) => ({ key: x.key, label: x.label, accessibilityLabel: x.accessibilityLabel }))}
          value={range}
          onChange={(v) => {
            setActive(null)
            setRange(v)
          }}
          size="sm"
          accessibilityLabel="Range"
          maxFontSizeMultiplier={2}
        />
        {error && !data && (
          <>
            <AppText size="sm" weight="bold" color="danger">{error}</AppText>
            <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />
          </>
        )}
        {loading && !data && <AppText size="sm" color="inkDim">Loading {midName(info)}...</AppText>}
        {data && (
          <>
            <View style={[styles.tiles, stacked && styles.tilesStacked]}>
              <StatTile
                label="Average a day"
                value={avg.value === null ? '—' : nutrientText(avg.value, info, masked)}
                sub={trackedLine(avg)}
                onPress={masked ? peek : undefined}
                accessibilityLabel={`Average a day, ${avgSpoken}, ${trackedLine(avg)}`}
              />
              <StatTile
                label="Your target"
                value={targetText(data.targets, key, masked)}
                sub={target === undefined ? 'set one in Goals' : tileSub(kind)}
                onPress={target === undefined && !paused ? () => router.push('/nutrient-targets') : masked ? peek : undefined}
                accessibilityLabel={target === undefined ? 'Your target, none set' : tileLabel(key, target, kind, masked)}
              />
            </View>
            <Card style={styles.card}>
              {days.length === 0
                ? <AppText size="sm" color="inkDim">No meals logged {rangeWords(r.from, r.to)}.</AppText>
                : (
                    <NutrientChart
                      days={bars}
                      nutrient={key}
                      target={target}
                      average={avg.value}
                      masked={masked}
                      activeIndex={active}
                      onScrub={setActive}
                      summary={chartSummary(key, r, avg, target, masked, kind)}
                    />
                  )}
            </Card>
            <AppText size="xs" color="inkDim">{AVERAGE_HELP}</AppText>

            {!!top.data && top.data.items.length > 0 && (
              <View style={styles.section}>
                <SectionHeader label="Most from" detail={rangeWords(r.from, r.to)} />
                <Card padded={false}>
                  {top.data.items.map((item, i) => (
                    <View
                      key={item.name}
                      style={[styles.row, i > 0 && styles.divider, stacked && styles.rowStacked]}
                      accessible
                      accessibilityLabel={`${item.name}, ${timesText(item.times)}, ${masked ? HIDDEN_LABEL : nutrientSpoken(item.amount, info, false)}`}
                    >
                      <View style={!stacked && styles.flex}>
                        <AppText size="sm" weight="bold">{item.name}</AppText>
                        <AppText size="xs" color="inkDim">{timesText(item.times)}</AppText>
                      </View>
                      <AppText size="sm" weight="black">{topAmount(item, key, masked)}</AppText>
                    </View>
                  ))}
                </Card>
              </View>
            )}
          </>
        )}
      </Pressable>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.lg },
  card: { gap: spacing.xs },
  section: { gap: spacing.sm },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  tilesStacked: { flexDirection: 'column' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 },
  rowStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
})
