import { StyleSheet, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import type { DayReply, Page, Workout } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import MealRow from '@/components/rows/MealRow'
import WorkoutRow from '@/components/rows/WorkoutRow'
import GradientCard from '@/components/shell/GradientCard'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import KcalRing from '@/components/today/KcalRing'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import SectionHeader from '@/components/ui/SectionHeader'
import StatTile from '@/components/ui/StatTile'
import { isDayKey } from '@/lib/days'
import { countText, formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { openForEdit } from '@/lib/food/editing'
import { isPending, pendingMeals } from '@/lib/pendingDay'
import { dayPath, dayWorkoutsPath, pastDayLine, pastDaySpoken, weightThatDay } from '@/lib/pastDay'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { dayHeading, glassesWord, mealsInOrder, ringShare, waterBars, withoutPending } from '@/lib/today'
import { openWorkoutForEdit } from '@/lib/workout/editing'
import { useConnectivity } from '@/store/connectivity'
import { useOutbox } from '@/store/outbox'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { barGradients, spacing } from '@/theme'

// A day from the calendar (SNW-69, mockup day.html): Today's layout for that date, read from
// GET /day?date= and GET /workouts for the day. Its meals and workouts open for editing as the
// Food tab's do; nothing is added to a past day (S12).
export default function PastDay() {
  const date = String(useLocalSearchParams<{ date: string }>().date ?? '')
  const valid = isDayKey(date)
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const offline = useConnectivity((s) => s.offline)
  const timeZone = useSession((s) => s.user?.timeZone) ?? 'Asia/Kolkata'
  const { data: served, loading, error, refetch, fromCache } = useApiQuery<DayReply>(valid ? dayPath(date) : null)
  const { data: workoutPage } = useApiQuery<Page<Workout>>(valid ? dayWorkoutsPath(date) : null)
  const pending = usePendingDeletes((p) => p.keys)
  const shown = served ? withoutPending(served, workoutPage?.items ?? [], pending) : null
  const day = served && shown ? { ...served, meals: shown.meals, kcal: { ...served.kcal, eaten: shown.eaten }, burned: shown.burned } : null
  const workouts = shown?.workouts ?? []
  // A meal waiting to sync for this day shows as its own row, as on Today (its dot is on the calendar).
  const waiting = pendingMeals(useOutbox((s) => s.items), timeZone, served?.meals ?? []).filter((m) => m.day === date)
  const meals = day ? [...day.meals, ...waiting] : []
  const peek = () => masked && useSettings.getState().peek()
  const weight = day ? weightThatDay(day, masked) : null

  return (
    <ScreenScaffold title={valid ? dayHeading(date) : 'Day'} back strip={<StatusStrip fromCache={fromCache} />} onRefresh={valid ? refetch : undefined}>
      <View style={styles.gap}>
        {!valid && <AppText size="sm" color="inkDim">This day can't be opened.</AppText>}
        {error && !day && (
          <Card style={styles.card}>
            <AppText size="sm" weight="bold">{offline ? 'No saved copy of this day' : error}</AppText>
            {offline && <AppText size="xs" color="inkDim">Connect to open it.</AppText>}
            <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />
          </Card>
        )}
        {loading && !day && <AppText size="sm" color="inkDim">Loading the day...</AppText>}
        {day && weight && (
          <>
            <PressableScale onPress={peek} disabled={!masked} scaleTo={0.98} haptic={masked} accessibilityRole="summary" accessibilityHint={masked ? 'Shows the figures for a moment' : undefined}>
              <GradientCard style={styles.hero}>
                <KcalRing
                  share={masked ? null : ringShare(day.kcal.eaten, day.kcal.target)}
                  big={formatHealth(day.kcal.eaten, 'kcalNumber')}
                  small={day.kcal.target === null ? 'kcal' : `of ${formatHealth(day.kcal.target, 'kcalNumber')}`}
                />
                <View style={styles.heroText} accessible accessibilityLabel={pastDaySpoken(day, masked)}>
                  <Caps>Eaten</Caps>
                  <AppText size="lg" weight="black" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{formatHealth(day.kcal.eaten, 'kcal')}</AppText>
                  <AppText size="xs" weight="semibold" color="inkDim">{pastDayLine(day, masked)}</AppText>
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
              <StatTile label="Workouts" value={countText(workouts.length, null, masked)} sub="that day" onPress={masked ? peek : undefined} accessibilityLabel={masked ? `Workouts, ${HIDDEN_LABEL}` : `Workouts, ${workouts.length} that day`} />
              <StatTile label="Weight" value={weight.value} sub={weight.sub} onPress={masked ? peek : undefined} accessibilityLabel={weight.spoken} />
              <StatTile
                label="Water"
                value={countText(day.water.glasses, null, masked)}
                sub={masked ? 'glasses' : glassesWord(day.water.glasses, null)}
                onPress={masked ? peek : undefined}
                accessibilityLabel={masked ? `Water, ${HIDDEN_LABEL}` : `Water, ${day.water.glasses} ${glassesWord(day.water.glasses, null)}`}
              >
                <View style={styles.bars}>
                  {waterBars(masked ? 0 : day.water.glasses, day.water.goal).map((full, i) => <View key={i} style={[styles.bar, full && styles.barFull]} />)}
                </View>
              </StatTile>
            </View>

            {meals.length === 0 && workouts.length === 0 ? (
              <Card style={styles.empty}>
                <Icon name="meal" size={22} containerSize={44} containerRadius={14} container="square" gradient="orange" />
                <AppText size="sm" weight="bold">Nothing logged that day</AppText>
                <AppText size="xs" color="inkDim" style={styles.center}>Meals and workouts from that day show here.</AppText>
              </Card>
            ) : (
              <>
                {meals.length > 0 && (
                  <>
                    <SectionHeader label="Meals" detail="Estimates" />
                    <Card padded={false}>
                      {mealsInOrder(meals).map((meal, i) => (
                        <MealRow key={meal._id} meal={meal} first={i === 0} timeZone={timeZone} pending={isPending(meal)} onPress={paused || isPending(meal) ? undefined : () => { openForEdit(meal); router.push('/food-entry') }} />
                      ))}
                    </Card>
                  </>
                )}
                {workouts.length > 0 && (
                  <>
                    <SectionHeader label="Workouts" />
                    <Card padded={false}>
                      {workouts.map((w, i) => (
                        <WorkoutRow key={w._id} workout={w} first={i === 0} timeZone={timeZone} onPress={paused ? undefined : () => { openWorkoutForEdit(w); router.push('/workout-entry') }} />
                      ))}
                    </Card>
                  </>
                )}
              </>
            )}
          </>
        )}
      </View>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.lg },
  card: { gap: spacing.xs },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  heroText: { flex: 1, gap: 2 },
  burn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  bars: { flexDirection: 'row', gap: 2, marginTop: 2 },
  bar: { flex: 1, height: 6, borderRadius: 2, maxWidth: 10, backgroundColor: 'rgba(255,220,200,0.12)' },
  barFull: { backgroundColor: barGradients.blue[1] },
  empty: { alignItems: 'center', gap: spacing.xs },
  center: { textAlign: 'center' },
})
