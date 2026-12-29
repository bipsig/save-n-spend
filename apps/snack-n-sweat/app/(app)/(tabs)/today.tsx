import { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import AppHeader from '@/components/shell/AppHeader'
import GradientCard from '@/components/shell/GradientCard'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import MealRow from '@/components/rows/MealRow'
import WorkoutRow from '@/components/rows/WorkoutRow'
import KcalRing from '@/components/today/KcalRing'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Fab from '@/components/ui/Fab'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import SectionHeader from '@/components/ui/SectionHeader'
import StatTile from '@/components/ui/StatTile'
import type { DayReply, Page, WaterBody, WaterReply, Workout } from '@snack-n-sweat/types'
import { put } from '@/lib/api/client'
import { countText, formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { openForEdit } from '@/lib/food/editing'
import { haptics } from '@/lib/haptics'
import { sendKeyed } from '@/lib/idempotency'
import { loadTables } from '@/lib/tables'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { glassesWord, mealsInOrder, ringShare, waterBars, withoutPending } from '@/lib/today'
import { createWaterQueue, nextGlasses } from '@/lib/water'
import { openWorkoutForEdit } from '@/lib/workout/editing'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { barGradients, spacing } from '@/theme'

// The home tab (design 2.3, mockup 02), opening on Save n Spend Home's AppHeader: avatar,
// greeting, name, and the streak pill from 3 days. Burned kcal sits under the eaten figure and
// is never taken off "left" (D7). Every figure goes through formatHealth, so privacy mode masks
// them all.
export default function Today() {
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const user = useSession((s) => s.user)
  const timeZone = user?.timeZone ?? 'Asia/Kolkata'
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
    <ScreenScaffold
      header={<AppHeader name={user?.name ?? user?.email ?? ''} streakDays={day?.streakDays} />}
      strip={<StatusStrip fromCache={fromCache} />}
      onRefresh={refetch}
      floating={!paused && <Fab label="Add a meal" onPress={() => router.push('/food-entry')} />}
    >
      {error && !day && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
      {loading && !day && <AppText size="sm" color="inkDim">Loading today...</AppText>}
      {day && (
        <View style={[styles.gap, paused && styles.dim]}>
          <PressableScale onPress={peek} disabled={!masked} scaleTo={0.98} haptic={masked} accessibilityRole="summary" accessibilityHint={masked ? 'Shows the figures for a moment' : undefined}>
            <GradientCard style={styles.hero}>
              <KcalRing
                share={masked ? null : ringShare(day.kcal.eaten, day.kcal.target)}
                big={formatHealth(day.kcal.eaten, 'kcalNumber')}
                small={day.kcal.target === null ? 'kcal' : `of ${formatHealth(day.kcal.target, 'kcalNumber')}`}
              />
              <View
                style={styles.heroText}
                accessible
                accessibilityLabel={masked ? `Eaten today, ${HIDDEN_LABEL}` : `Eaten today, about ${day.kcal.eaten} kilocalories${day.kcal.target === null ? '' : `, ${formatHealth(day.kcal.target - day.kcal.eaten, 'kcalLeft')}`}. Estimate.${day.burned.workouts > 0 ? ` Estimated ${day.burned.kcal} kilocalories burned in workouts.` : ''}`}
              >
                <Caps>Eaten today</Caps>
                <AppText size="lg" weight="black" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{formatHealth(day.kcal.eaten, 'kcal')}</AppText>
                <AppText size="xs" weight="semibold" color="inkDim">
                  {day.kcal.target === null ? 'Estimate · no daily target yet' : `${formatHealth(day.kcal.target - day.kcal.eaten, 'kcalLeft')} · estimate`}
                </AppText>
                {day.burned.workouts > 0 && (
                  <View style={styles.burn}>
                    <Icon name="burned" size={14} color="warning" />
                    <AppText size="xs" weight="bold" color="warning" style={styles.flex}>{formatHealth(day.burned.kcal, 'burned')}</AppText>
                  </View>
                )}
              </View>
            </GradientCard>
          </PressableScale>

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
                  <View key={i} style={[styles.bar, full && styles.barFull]} />
                ))}
              </View>
            </StatTile>
          </View>

          <SectionHeader label="Meals today" detail={day.meals.length > 0 ? 'Estimates' : undefined} />
          {day.meals.length === 0 ? (
            <Card style={styles.empty}>
              <Icon name="meal" size={22} containerSize={44} containerRadius={14} container="square" gradient="orange" />
              <AppText size="sm" weight="bold">Nothing logged today</AppText>
              <AppText size="xs" color="inkDim" style={styles.center}>Meals you add show here with their estimates.</AppText>
              {!paused && <View style={styles.centredPill}><Button label="Add a meal" pill icon="add" size="sm" onPress={() => router.push('/food-entry')} /></View>}
            </Card>
          ) : (
            <Card padded={false}>
              {mealsInOrder(day.meals).map((meal, i) => (
                <MealRow key={meal._id} meal={meal} first={i === 0} timeZone={timeZone} onPress={paused ? undefined : () => { openForEdit(meal); router.push('/food-entry') }} />
              ))}
            </Card>
          )}

          {todaysWorkouts.length > 0 && (
            <>
              <SectionHeader label="Workouts today" />
              <Card padded={false}>
                {todaysWorkouts.map((w, i) => (
                  <WorkoutRow key={w._id} workout={w} first={i === 0} timeZone={timeZone} onPress={paused ? undefined : () => { openWorkoutForEdit(w); router.push('/workout-entry') }} />
                ))}
              </Card>
            </>
          )}

          {error && <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />}
          {/* Room for the FAB over the last row. */}
          <View style={styles.fabRoom} />
        </View>
      )}
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.lg },
  dim: { opacity: 0.55 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  heroText: { flex: 1, gap: 2 },
  burn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  bars: { flexDirection: 'row', gap: 2, marginTop: 2 },
  bar: { flex: 1, height: 6, borderRadius: 2, maxWidth: 10, backgroundColor: 'rgba(255,220,200,0.12)' },
  barFull: { backgroundColor: barGradients.blue[1] },
  empty: { alignItems: 'center', gap: spacing.xs },
  center: { textAlign: 'center' },
  // Button's pill wrapper aligns itself to the start, for header actions.
  centredPill: { alignSelf: 'center' },
  fabRoom: { height: 64 },
})
