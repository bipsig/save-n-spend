import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import StatusStrip from '@/components/shell/StatusStrip'
import TabHeader from '@/components/shell/TabHeader'
import MealRow from '@/components/rows/MealRow'
import WorkoutRow from '@/components/rows/WorkoutRow'
import KcalRing from '@/components/today/KcalRing'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Fab from '@/components/ui/Fab'
import Icon from '@/components/ui/Icon'
import StatTile from '@/components/ui/StatTile'
import type { DayReply, Page, WaterBody, WaterReply, Workout } from '@snack-n-sweat/types'
import { put } from '@/lib/api/client'
import { burnedLine, countText, formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { openForEdit } from '@/lib/food/editing'
import { haptics } from '@/lib/haptics'
import { sendKeyed } from '@/lib/idempotency'
import { loadTables } from '@/lib/tables'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { dayHeading, glassesWord, mealsInOrder, ringShare, streakLine, waterBars, withoutPending } from '@/lib/today'
import { createWaterQueue, nextGlasses } from '@/lib/water'
import { openWorkoutForEdit } from '@/lib/workout/editing'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { caps, radius, spacing, useColors } from '@/theme'

// The home tab (design 2.3, mockup 02). Burned kcal sits under the ring and is never taken
// off "left" (D7). Every figure goes through formatHealth, so privacy mode masks them all.
export default function Today() {
  const c = useColors()
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const { data: served, loading, error, refetch, fromCache } = useApiQuery<DayReply>('/day')
  const { data: workoutPage } = useApiQuery<Page<Workout>>(served ? `/workouts?from=${served.date}&to=${served.date}` : null)
  // Entries in their undo window are already gone from every figure here (SNW-27).
  const pending = usePendingDeletes((p) => p.keys)
  const shown = served ? withoutPending(served, workoutPage?.items ?? [], pending) : null
  const day = served && shown
    ? { ...served, meals: shown.meals, kcal: { ...served.kcal, eaten: shown.eaten }, burned: shown.burned, workouts: { ...served.workouts, week: shown.week } }
    : served
  const todaysWorkouts = shown?.workouts ?? []
  const peek = () => masked && useSettings.getState().peek()
  // The food and activity tables are checked at most once a day, when Today opens (design 5.6).
  useEffect(loadTables, [])

  // Water: the tapped count shows at once and stays until the writes are done and /day is read again.
  const [glassesShown, setGlassesShown] = useState<number | null>(null)
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch
  const taps = useRef(0)
  const water = useMemo(() => createWaterQueue(
    async (date, glasses) => {
      const body: WaterBody = { glasses }
      await sendKeyed(`water:${date}`, 'PUT', `/water/${date}`, body, (idempotencyKey) => put<WaterReply>(`/water/${date}`, body, { idempotencyKey }))
    },
    (err) => toast.fromError(err, "Couldn't save water. Try again"),
    () => {
      const at = taps.current
      void refetchRef.current().finally(() => taps.current === at && setGlassesShown(null))
    },
  ), [])
  const glasses = glassesShown ?? day?.water.glasses ?? 0
  const changeWater = (dir: 1 | -1) => {
    if (!day) return
    const next = nextGlasses(glasses, dir)
    if (next === glasses) return haptics.warning()
    if (dir === 1) haptics.tap()
    else haptics.select()
    taps.current++
    setGlassesShown(next)
    water.push(day.date, next)
  }

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void refetch()} tintColor={c.primary} />}
      >
        <TabHeader title="Today" overline={day ? dayHeading(day.date) : ' '} />
        <StatusStrip fromCache={fromCache} />
        {error && !day && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
        {loading && !day && <AppText size="sm" color="inkDim">Loading today...</AppText>}
        {day && (
          <View style={[styles.gap, paused && styles.dim]}>
            <Pressable onPress={peek} disabled={!masked} accessibilityHint={masked ? 'Shows the figures for a moment' : undefined} style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
              <View style={styles.hero}>
                <KcalRing
                  share={masked ? null : ringShare(day.kcal.eaten, day.kcal.target)}
                  big={formatHealth(day.kcal.eaten, 'kcalNumber')}
                  small={day.kcal.target === null ? 'kcal' : `of ${formatHealth(day.kcal.target, 'kcal')}`}
                />
                <View
                  style={styles.heroText}
                  accessible
                  accessibilityLabel={masked ? `Eaten today, ${HIDDEN_LABEL}` : `Eaten today, about ${day.kcal.eaten} kilocalories${day.kcal.target === null ? '' : `, ${formatHealth(day.kcal.target - day.kcal.eaten, 'kcalLeft')}`}. Estimate.`}
                >
                  <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]}>Eaten today</AppText>
                  {day.kcal.target === null ? (
                    <AppText size="md" weight="black" color="primary">{formatHealth(day.kcal.eaten, 'kcal')}</AppText>
                  ) : (
                    <AppText size="md" weight="black" color="primary">{formatHealth(day.kcal.target - day.kcal.eaten, 'kcalLeft')}</AppText>
                  )}
                  <AppText size="xs" color="gray700">
                    {day.kcal.target === null ? 'Estimate · no daily target yet' : `Estimate · target ${formatHealth(day.kcal.target, 'kcalNumber')}`}
                  </AppText>
                </View>
              </View>
              {day.burned.workouts > 0 && (
                <View style={[styles.burn, { borderTopColor: c.lineSoft }]} accessible accessibilityLabel={masked ? `Burned in workouts, ${HIDDEN_LABEL}` : `Estimated ${day.burned.kcal} kilocalories burned in workouts`}>
                  <Icon name="burned" size={16} color="primary" />
                  <AppText size="xs" weight="bold" color="inkSecondary" style={styles.flex}>{burnedLine(day.burned.kcal, masked)}</AppText>
                </View>
              )}
            </Pressable>

            <View style={styles.tiles}>
              <StatTile label="Workouts" value={countText(day.workouts.week, day.workouts.goal, masked)} sub="this week" onPress={paused ? undefined : () => router.push('/workout-entry')} />
              <StatTile
                label="Weight"
                onPress={paused ? undefined : () => router.push('/add-weight')}
                value={day.weight.latestG === null ? 'Add' : formatHealth(day.weight.latestG, 'weight')}
                sub={day.weight.latestG === null ? 'no weight yet' : day.weight.change30dG === null ? 'latest' : `${formatHealth(day.weight.change30dG, 'weightChange')} in 30 days`}
              />
              <StatTile
                label="Water"
                value={countText(glasses, day.water.goal, masked)}
                sub={masked ? 'glasses' : glassesWord(glasses, day.water.goal)}
                onPress={paused ? undefined : () => changeWater(1)}
                onLongPress={paused ? undefined : () => changeWater(-1)}
                accessibilityHint={paused ? undefined : 'Adds a glass. Long press takes one off'}
                adjust={paused ? undefined : { increment: () => changeWater(1), decrement: () => changeWater(-1) }}
                accessibilityLabel={masked ? `Water, ${HIDDEN_LABEL}` : `Water, ${countText(glasses, day.water.goal, false)} ${glassesWord(glasses, day.water.goal)}`}
              >
                <View style={styles.bars}>
                  {waterBars(masked ? 0 : glasses, day.water.goal).map((full, i) => (
                    <View key={i} style={[styles.bar, { backgroundColor: full ? c.brandDeep : c.track }]} />
                  ))}
                </View>
              </StatTile>
            </View>

            <View style={styles.between}>
              <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]} accessibilityRole="header">Meals today</AppText>
              <AppText size="xs" color="inkDim">Estimates</AppText>
            </View>
            {day.meals.length === 0 ? (
              <View style={[styles.card, styles.empty, { backgroundColor: c.card, borderColor: c.line }]}>
                <AppText size="sm" weight="bold">Nothing logged today</AppText>
                <AppText size="xs" color="gray700">Meals you add show here with their estimates.</AppText>
                {!paused && <Button label="Add a meal" variant="ghost" size="sm" onPress={() => router.push('/food-entry')} />}
              </View>
            ) : (
              <View style={[styles.card, styles.list, { backgroundColor: c.card, borderColor: c.line }]}>
                {mealsInOrder(day.meals).map((meal) => (
                  <MealRow key={meal._id} meal={meal} timeZone={timeZone} onPress={paused ? undefined : () => { openForEdit(meal); router.push('/food-entry') }} />
                ))}
              </View>
            )}

            {todaysWorkouts.length > 0 && (
              <>
                <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]} accessibilityRole="header">Workouts today</AppText>
                <View style={[styles.card, styles.list, { backgroundColor: c.card, borderColor: c.line }]}>
                  {todaysWorkouts.map((w) => (
                    <WorkoutRow key={w._id} workout={w} timeZone={timeZone} onPress={paused ? undefined : () => { openWorkoutForEdit(w); router.push('/workout-entry') }} />
                  ))}
                </View>
              </>
            )}

            {streakLine(day.streakDays) && (
              <View style={[styles.streak, { backgroundColor: c.card, borderColor: c.line }]}>
                <Icon name="streak" size={16} color="primary" />
                <AppText size="xs" weight="bold" color="inkSecondary">{streakLine(day.streakDays)}</AppText>
              </View>
            )}
            {error && <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />}
          </View>
        )}
      </ScrollView>
      {!paused && <Fab label="Add a meal" onPress={() => router.push('/food-entry')} />}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.lg, paddingBottom: 120 },
  gap: { gap: spacing.lg },
  dim: { opacity: 0.55 },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  heroText: { flex: 1, gap: 2 },
  caps: { textTransform: 'uppercase' },
  burn: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1 },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  bars: { flexDirection: 'row', gap: 2, marginTop: 2 },
  bar: { flex: 1, height: 8, borderRadius: 2, maxWidth: 10 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  empty: { gap: spacing.xs },
  list: { paddingVertical: spacing.sm },
  streak: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.full, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
})
