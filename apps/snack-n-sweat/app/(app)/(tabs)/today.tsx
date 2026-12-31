import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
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
import GetStarted from '@/components/today/GetStarted'
import NutrientsCard from '@/components/today/NutrientsCard'
import UnsyncedSheet from '@/components/today/UnsyncedSheet'
import WeekCard from '@/components/today/WeekCard'
import Highlights from '@/components/today/Highlights'
import type { DayReply, HighlightsReply, ListReply, MeReply, MyFood, Page, UsualMealBody, UsualMealReply, WeekReview, Workout } from '@snack-n-sweat/types'
import { post } from '@/lib/api/client'
import { dismissKeysOf, REPEAT_MEAL_QUIET, todayHighlights, usualSaver, type ShownHighlight } from '@/lib/highlights'
import { sendKeyed } from '@/lib/idempotency'
import type { FirstStepsFlag } from '@/lib/api/contract'
import { countText, formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { openForEdit } from '@/lib/food/editing'
import { haptics } from '@/lib/haptics'
import { buildSteps, progressOf, showsGetStarted } from '@/lib/onboarding'
import { failedItems, failedLine, isPending, ringNote, withQueued } from '@/lib/pendingDay'
import { dayTrackingLine, shownDay, withPreview } from '@/lib/nutrients/view'
import { loadTables, useFoodTable } from '@/lib/tables'
import { refetchIfStale, useApiQuery } from '@/lib/query/useApiQuery'
import { useTodayReply } from '@/lib/query/useTodayReply'
import { firstDayOf, todayIn } from '@/lib/days'
import { glassesWord, mealsInOrder, meChanges, NEW_DAY_WATER, noteStack, ringShare, waterBars, withoutPending } from '@/lib/today'
import { showsWeekCard, waitingInWeek, weekPath, weekToAsk } from '@/lib/weekReview'
import { createWaterQueue, nextGlasses } from '@/lib/water'
import { openWorkoutForEdit } from '@/lib/workout/editing'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useConnectivity } from '@/store/connectivity'
import { useOutbox, writeOrQueue } from '@/store/outbox'
import { useSeen } from '@/store/seen'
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
  // A reply of another day reads again once a day: across midnight the one on hand is
  // yesterday's. If the server still answers another day, its zone is the account's and it shows.
  const { data: reply, loading, error, refetch, fromCache, served, phoneToday: today, today: accountDay } = useTodayReply(timeZone)
  const staleReply = !!reply && !served
  const { data: workoutPage } = useApiQuery<Page<Workout>>(served ? `/workouts?from=${served.date}&to=${served.date}` : null)
  // Entries in their undo window are already gone from every figure here (SNW-27).
  const pending = usePendingDeletes((p) => p.keys)
  const shown = served ? withoutPending(served, workoutPage?.items ?? [], pending) : null
  const withoutDeleted = served && shown
    ? { ...served, meals: shown.meals, kcal: { ...served.kcal, eaten: shown.eaten }, burned: shown.burned, workouts: { ...served.workouts, week: shown.week } }
    : served
  // Entries waiting on the phone (SNW-55): their own rows, the ring with their kcal (Q15), and
  // the queued weight and water in place of the server's.
  const outbox = useOutbox((s) => s.items)
  const queued = withoutDeleted ? withQueued(withoutDeleted, shown?.workouts ?? [], outbox, timeZone) : null
  const failed = failedItems(outbox)
  const [failedOpen, setFailedOpen] = useState(false)
  const day = withoutDeleted && queued
    ? {
        ...withoutDeleted,
        kcal: { ...withoutDeleted.kcal, eaten: queued.eaten },
        workouts: { ...withoutDeleted.workouts, week: queued.week },
        water: { ...withoutDeleted.water, glasses: queued.waterGlasses },
        weight: queued.weight,
      }
    : withoutDeleted
  // A waiting meal's nutrients are the phone's preview until the server works them out (Q10).
  const foods = useFoodTable((t) => t.value)
  // Own figures only matter for a waiting meal, so they're read only while one waits.
  const { data: mine } = useApiQuery<ListReply<MyFood>>(queued?.pendingMeals.length ? '/my-foods' : null)
  const pendingMeals = (queued?.pendingMeals ?? []).map((m) => withPreview(m, foods, mine?.items))
  const meals = day ? [...day.meals, ...pendingMeals] : []
  const nutrients = served && shown ? shownDay(served.nutrients, served.meals, [...shown.meals, ...pendingMeals]) : null
  const workouts = [...(shown?.workouts ?? []), ...(queued?.pendingWorkouts ?? [])]
  const peek = () => masked && useSettings.getState().peek()

  // Get started (SNW-59): goals and the four firsts from GET /me, which every write marks stale,
  // so a step ticks when the screen that did it closes.
  const { data: me, fromCache: meFromCache } = useApiQuery<MeReply & FirstStepsFlag>('/me')
  // And on coming back to Today, for what changed off this phone (another phone, a restore).
  useFocusEffect(useCallback(() => refetchIfStale('/me'), []))
  // A zone or first day changed off this phone reaches the session here, not only at boot.
  useEffect(() => {
    const changes = me && user && !meFromCache ? meChanges(user, me.user) : null
    if (changes && user) useSession.getState().setUser({ ...user, ...changes })
  }, [me, meFromCache, user])
  const userId = user?._id ?? null
  useEffect(() => {
    if (userId) void useSeen.getState().hydrate(userId)
  }, [userId])
  const seenReady = useSeen((s) => userId !== null && s.userId === userId)
  const hidden = useSeen((s) => s.getStartedHidden)
  const progress = me?.firstSteps ? progressOf(buildSteps({ goals: me.user.goals, firstSteps: me.firstSteps, queued: outbox })) : null
  const showGetStarted = !!progress && showsGetStarted({ hidden, seenReady, allDone: progress.allDone })
  // The weekly review (SNW-66): last week, from Monday until × or the next Monday. Asked by its
  // Monday, so a saved copy is always of the week it names; with none, offline shows no card.
  const sinceDay = user ? firstDayOf(user, timeZone) : null
  const weekHidden = useSeen((s) => s.weekCardHidden)
  const weekStart = seenReady ? weekToAsk({ today, hiddenWeek: weekHidden, sinceDay }) : null
  const { data: week } = useApiQuery<WeekReview>(weekStart ? weekPath(weekStart) : null)
  const showWeek = !!weekStart && showsWeekCard({ reply: week, hiddenWeek: weekHidden, sinceDay })
  // Highlights (SNW-68), the weight milestone among them: every write marks them stale, and
  // coming back to Today reads them again once they are.
  const { data: highlightReply } = useApiQuery<HighlightsReply>('/highlights')
  useFocusEffect(useCallback(() => refetchIfStale('/highlights'), []))
  const dismissed = useSeen((s) => s.dismissed)
  // Matched with the day Today shows, the server's when its zone and this phone's differ: a saved
  // copy of another day's highlights may no longer be true.
  const highlights = seenReady ? todayHighlights(highlightReply, accountDay, dismissed, masked) : []
  const [savingUsual, setSavingUsual] = useState<string | null>(null)
  // Each meal saved once (SNW-112): the key is cleared on success, and a reply read before the
  // save still offers the meal.
  const [saver] = useState(() => usualSaver(async ({ mealId, name }) => {
    const body: UsualMealBody = { fromMealId: mealId, name }
    setSavingUsual(mealId)
    try {
      await sendKeyed(`usual:highlight:${mealId}`, 'POST', '/usual-meals', body, (idempotencyKey) => post<UsualMealReply>('/usual-meals', body, { idempotencyKey }))
    }
    finally {
      setSavingUsual(null)
    }
  }))
  useEffect(() => saver.settle(highlightReply), [saver, highlightReply])
  const saveUsual = async (h: ShownHighlight) => {
    if (!h.action) return
    try {
      if (!(await saver.save(h.action))) return
      useSeen.getState().dismiss(REPEAT_MEAL_QUIET, accountDay)
      toast.success(`${h.action.name} saved as a usual meal`)
    }
    catch (err) {
      toast.fromError(err, "Couldn't save the usual meal")
    }
  }
  const stack = noteStack({ failed: failed.length > 0, weekly: showWeek, getStarted: showGetStarted, highlights: highlights.length > 0 })
  // The food and activity tables are checked at most once a day, when Today opens (design 5.6).
  useEffect(loadTables, [])

  // Water: the tapped count shows at once and stays until the writes are done and /day is read again.
  const [glassesShown, setGlassesShown] = useState<number | null>(null)
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch
  const taps = useRef(0)
  const water = useMemo(() => createWaterQueue(
    async (date, glasses) => {
      // No answer: the count waits in the queue and the tile keeps showing it (SNW-55).
      await writeOrQueue(`water:${date}`, { kind: 'water', day: date, body: { glasses } })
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
    // A new day since this reply was read: the tap would go to yesterday (SNW-78).
    if (day.date !== todayIn(timeZone)) {
      haptics.warning()
      toast.info(NEW_DAY_WATER)
      void refetch()
      return
    }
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
      {(loading || (staleReply && !error)) && !day && <AppText size="sm" color="inkDim">Loading today...</AppText>}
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
                {!!queued?.waitingInRing && <AppText size="xs" weight="semibold" color="info">{ringNote(queued.waitingInRing)}</AppText>}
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

          {stack.map((note) => {
            switch (note) {
              case 'failed':
                return (
                  <PressableScale key={note} onPress={() => setFailedOpen(true)} scaleTo={0.98} accessibilityRole="button" accessibilityHint="Shows each one with what went wrong">
                    <Card style={styles.failed}>
                      <Icon name="warning" size={16} containerSize={30} containerRadius={9} container="square" gradient="amber" />
                      <AppText size="sm" weight="bold" style={styles.flex}>{failedLine(failed.length)}</AppText>
                      <Icon name="chevronRight" size={18} color="inkDim" />
                    </Card>
                  </PressableScale>
                )
              case 'weekly':
                return week ? (
                  <WeekCard
                    key={note}
                    review={week}
                    today={today}
                    masked={masked}
                    waiting={waitingInWeek(outbox, week, timeZone)}
                    onOpen={() => router.push({ pathname: '/week-review', params: { start: week.week.start } })}
                    onHide={() => useSeen.getState().hideWeekCard(week.week.start)}
                  />
                ) : null
              case 'getStarted':
                return progress ? (
                  <GetStarted
                    key={note}
                    progress={progress}
                    onStepPress={paused ? undefined : (step) => router.push(step.route)}
                    onHide={() => useSeen.getState().hideGetStarted()}
                  />
                ) : null
              case 'highlights':
                return (
                  <Highlights
                    key={note}
                    items={highlights}
                    saving={savingUsual}
                    onOpen={paused ? undefined : (h) => h.link && router.navigate({ pathname: '/progress', params: h.link })}
                    onPeek={peek}
                    onAction={paused ? undefined : (h) => void saveUsual(h)}
                    onDismiss={paused ? undefined : (h) => useSeen.getState().dismiss(dismissKeysOf(h), accountDay)}
                  />
                )
              default:
                return null
            }
          })}

          {/* A data card, not a note: it sits under the note stack and isn't one of its two. */}
          {nutrients && meals.length > 0 && (
            <NutrientsCard
              day={nutrients}
              targets={served?.nutrients?.targets ?? {}}
              kinds={served?.nutrients?.targetKinds ?? user?.nutrientTargetKinds}
              tracking={dayTrackingLine(day.meals)}
              waiting={pendingMeals.length}
              masked={masked}
              onPeek={peek}
              onOpen={paused ? undefined : () => router.push({ pathname: '/day-nutrients', params: { date: day.date } })}
            />
          )}

          <SectionHeader label="Meals today" detail={meals.length > 0 ? 'Estimates' : undefined} />
          {meals.length === 0 ? (
            <Card style={styles.empty}>
              <Icon name="meal" size={22} containerSize={44} containerRadius={14} container="square" gradient="orange" />
              <AppText size="sm" weight="bold">Nothing logged today</AppText>
              <AppText size="xs" color="inkDim" style={styles.center}>Meals you add show here with their estimates.</AppText>
              {!paused && <View style={styles.centredPill}><Button label="Add a meal" pill icon="add" size="sm" onPress={() => router.push('/food-entry')} /></View>}
            </Card>
          ) : (
            <Card padded={false}>
              {mealsInOrder(meals).map((meal, i) => (
                // A waiting meal can't be edited until it lands: edits need the server.
                <MealRow key={meal._id} meal={meal} first={i === 0} timeZone={timeZone} pending={isPending(meal)} onPress={paused || isPending(meal) ? undefined : () => { openForEdit(meal); router.push('/food-entry') }} />
              ))}
            </Card>
          )}

          {workouts.length > 0 && (
            <>
              <SectionHeader label="Workouts today" />
              <Card padded={false}>
                {workouts.map((w, i) => (
                  <WorkoutRow key={w._id} workout={w} first={i === 0} timeZone={timeZone} pending={isPending(w)} onPress={paused || isPending(w) ? undefined : () => { openWorkoutForEdit(w); router.push('/workout-entry') }} />
                ))}
              </Card>
            </>
          )}

          {error && <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />}
          {/* Room for the FAB over the last row. */}
          <View style={styles.fabRoom} />
        </View>
      )}
      <UnsyncedSheet visible={failedOpen} onClose={() => setFailedOpen(false)} />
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
  failed: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  center: { textAlign: 'center' },
  // Button's pill wrapper aligns itself to the start, for header actions.
  centredPill: { alignSelf: 'center' },
  fabRoom: { height: 64 },
})
