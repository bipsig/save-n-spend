import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import Card from '@/components/data/Card'
import MonthCalendar from '@/components/progress/MonthCalendar'
import ExercisesView from '@/components/progress/ExercisesView'
import NutrientsView from '@/components/progress/NutrientsView'
import WeightChart from '@/components/progress/WeightChart'
import WeekRow, { AllWeeksRow } from '@/components/review/WeekRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Chip from '@/components/ui/Chip'
import Icon from '@/components/ui/Icon'
import SectionHeader from '@/components/ui/SectionHeader'
import SegmentedControl from '@/components/ui/SegmentedControl'
import StatTile from '@/components/ui/StatTile'
import type { ExerciseStat, ListReply, MonthReply, NutrientDaysReply, WeightRange, WeightsReply } from '@snack-n-sweat/types'
import { monthBounds, monthCells, monthPath, monthSummary, noSavedMonth, thisMonth, waitingMealDays } from '@/lib/calendar'
import { formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { linkedChip, nutrientDaysPath, PROGRESS_RANGE, rangeOf, type ChipAsk } from '@/lib/nutrients/average'
import { hasExercisesView, progressViews, shownView, viewsAsChips } from '@/lib/progress/exercises'
import { milestoneLine } from '@/lib/progress/milestones'
import { FIRST_RANGE, rangeFor, RANGES, toTargetText, trendStats, weightsPath, weightSummary } from '@/lib/progress/weightTrend'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useTodayReply } from '@/lib/query/useTodayReply'
import { dayHeading } from '@/lib/today'
import { dayMonth, firstDayOf } from '@/lib/days'
import { pastWeeks } from '@/lib/weekReview'
import { useConnectivity } from '@/store/connectivity'
import { useOutbox } from '@/store/outbox'
import { useSession } from '@/store/session'
import { useSettings, type ProgressView } from '@/store/settings'
import { colors, spacing } from '@/theme'

// Progress (design 2.7, small-features design 2.2): a segment, Days · Weight · Nutrients ·
// Exercises, remembered on this phone. Days holds the month calendar (SNW-69) and the weekly
// reviews (SNW-66); Weight holds the weight trend, its tiles and entries, with the milestone rings
// (SNW-72); Nutrients the last 30 days of one nutrient at a time (SNW-67); Exercises, from the
// first one logged, each exercise with its best set (SNW-120). One tooltip, owned here: a tap
// outside a chart, a new range or a new view closes it.
export default function Progress() {
  const user = useSession((s) => s.user)
  const timeZone = user?.timeZone ?? 'Asia/Kolkata'
  // The account's today, as Today takes it: the server's day when this phone's date differs.
  const { today } = useTodayReply(timeZone)
  const sinceDay = user ? firstDayOf(user, timeZone) : null
  const masked = usePrivacyMask()
  const { fontScale, width } = useWindowDimensions()
  const paused = useConnectivity((s) => s.paused)
  const offline = useConnectivity((s) => s.offline)
  const peek = () => masked && useSettings.getState().peek()

  // A link can ask for a view (Today's milestone note opens Weight); it is then the one kept.
  const saved = useSettings((s) => s.progressView)
  const { view: asked, month: askedMonth, key: askedKey } = useLocalSearchParams<{ view?: string; month?: string; key?: string }>()
  // Exercises is a segment from the first exercise logged (SNW-120 E20). The stats are shared
  // with the workout entry, so this is usually the saved copy.
  const statsQuery = useApiQuery<ListReply<ExerciseStat>>('/exercises/stats')
  const exerciseStats = statsQuery.data?.items
  const hasExercises = hasExercisesView(exerciseStats, saved)
  const views = progressViews(hasExercises)
  const view = shownView(saved, hasExercises)
  const viewChips = viewsAsChips(fontScale, width, views.length)
  // Days: the month calendar. A link can open a month (last month's highlight), within the bounds.
  const [month, setMonth] = useState(() => thisMonth(timeZone))
  // Nutrients: a run note asks for its chip (SNW-113 Q10); kept here, since the params clear at once.
  const [nutrientAsk, setNutrientAsk] = useState<ChipAsk | null>(null)
  useEffect(() => {
    if (asked === 'days' || asked === 'weight' || asked === 'nutrients' || asked === 'exercises') {
      useSettings.getState().setProgressView(asked)
      if (askedMonth && /^\d{4}-\d{2}$/.test(askedMonth) && askedMonth <= thisMonth(timeZone)) setMonth(askedMonth)
      const chip = linkedChip(asked, askedKey)
      if (chip) setNutrientAsk({ key: chip, at: Date.now() })
      router.setParams({ view: undefined, month: undefined, key: undefined })
      // SNW-120 10.1: `view=exercises&key=` opens that exercise's page over the list.
      if (asked === 'exercises' && askedKey) router.push({ pathname: '/exercise/[key]', params: { key: askedKey } })
    }
  }, [asked, askedMonth, askedKey, timeZone])

  const monthQuery = useApiQuery<MonthReply>(monthPath(month))
  const waiting = waitingMealDays(useOutbox((s) => s.items), timeZone)
  const reply = monthQuery.data
  const cells = reply ? monthCells(reply, waiting, masked) : []
  const bounds = monthBounds(month, reply?.today ?? today, reply?.since ?? sinceDay ?? today)
  const monthNotice = reply ? null : offline ? noSavedMonth(month) : monthQuery.error
  const openDay = (day: string) => (day === today ? router.navigate('/today') : router.push({ pathname: '/day/[date]', params: { date: day } }))
  // Weekly reviews (SNW-66): the last three closed weeks, dates only, then All weeks.
  const weeks = sinceDay ? pastWeeks(today, sinceDay) : []

  // Weight.
  const [range, setRange] = useState<WeightRange>(FIRST_RANGE)
  const [active, setActive] = useState<number | null>(null)
  const weightQuery = useApiQuery<WeightsReply>(weightsPath(range))
  const { data, loading, error, refetch } = weightQuery
  const items = data?.items ?? []
  const targetG = data?.targetG ?? null
  const stats = trendStats(items, targetG)
  const newestFirst = [...items].reverse()
  const close = () => active !== null && setActive(null)
  const reached = milestoneLine(data?.milestones)

  // Nutrients: read only once the view is open.
  const nutrientRange = rangeOf(PROGRESS_RANGE, today)
  const nutrientQuery = useApiQuery<NutrientDaysReply>(view === 'nutrients' ? nutrientDaysPath(nutrientRange) : null)

  const latest = items[items.length - 1]
  const shown = view === 'days' ? monthQuery : view === 'weight' ? weightQuery : view === 'nutrients' ? nutrientQuery : statsQuery
  return (
    <ScreenScaffold
      title="Progress"
      subtitle={view === 'weight' ? `Weight, ${rangeFor(range).words}` : view === 'exercises' ? 'Exercises, all time' : undefined}
      strip={<StatusStrip fromCache={shown.fromCache} />}
      onRefresh={shown.refetch}
      actions={paused ? [] : [{ kind: 'new', label: 'Add weight', onPress: () => router.push('/add-weight') }]}
    >
      <Pressable onPress={close} accessible={false} style={styles.gap}>
        {viewChips ? (
          // At large sizes three segments can't hold their labels on an SE: a chip row
          // wraps instead, each label whole and the same size.
          <View style={styles.views} accessibilityRole="tablist" accessibilityLabel="Progress view">
            {views.map((v) => (
              <Chip
                key={v.key}
                label={v.label}
                selected={view === v.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: view === v.key }}
                onPress={() => {
                  setActive(null)
                  useSettings.getState().setProgressView(v.key)
                }}
              />
            ))}
          </View>
        ) : (
          <SegmentedControl
            segments={views}
            value={view}
            onChange={(v) => {
              setActive(null)
              useSettings.getState().setProgressView(v)
            }}
            accessibilityLabel="Progress view"
            maxFontSizeMultiplier={2}
          />
        )}

        {view === 'days' && (
          <>
            <MonthCalendar
              month={month}
              reply={reply}
              cells={cells}
              summary={reply ? monthSummary(reply, cells, masked) : null}
              masked={masked}
              canBack={bounds.canBack}
              canForward={bounds.canForward}
              onMonth={setMonth}
              onDay={openDay}
              onSetTarget={paused ? undefined : () => router.push('/goals')}
              notice={monthNotice}
              loading={monthQuery.loading}
              onPeek={masked ? peek : undefined}
            />
            {weeks.length > 0 && sinceDay && (
              <>
                <SectionHeader label="Weekly reviews" />
                <Card padded={false}>
                  {weeks.slice(0, RECENT_WEEKS).map((start, i) => <WeekRow key={start} start={start} today={today} first={i === 0} />)}
                  <AllWeeksRow since={dayMonth(sinceDay)} />
                </Card>
              </>
            )}
          </>
        )}

        {view === 'nutrients' && (
          <NutrientsView
            reply={nutrientQuery.data}
            range={nutrientRange}
            sinceDay={sinceDay}
            loading={nutrientQuery.loading}
            error={nutrientQuery.error}
            onRetry={() => void nutrientQuery.refetch()}
            masked={masked}
            onPeek={peek}
            activeIndex={active}
            onScrub={setActive}
            asked={nutrientAsk}
            sessionKinds={user?.nutrientTargetKinds}
          />
        )}

        {view === 'exercises' && (
          <ExercisesView
            stats={exerciseStats}
            loading={statsQuery.loading}
            error={statsQuery.error}
            onRetry={() => void statsQuery.refetch()}
            masked={masked}
            today={today}
            onOpen={(key) => router.push({ pathname: '/exercise/[key]', params: { key } })}
          />
        )}

        {view === 'weight' && (
          <>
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
                    milestones={data?.milestones}
                    summary={weightSummary(items, range, masked, data?.milestones)}
                  />
                </Card>
                {!!reached && (
                  // Already in the chart's VoiceOver sentence.
                  <View style={styles.reached} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                    <Icon name="goals" size={16} color="success" />
                    <AppText size="xs" weight="bold" style={styles.flex} maxFontSizeMultiplier={2}>{reached}</AppText>
                  </View>
                )}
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
  reached: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: -spacing.sm },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  views: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
})
