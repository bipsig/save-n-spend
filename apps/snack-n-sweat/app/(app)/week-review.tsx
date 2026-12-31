import { StyleSheet, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import type { WeekReview } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import WeekBars from '@/components/review/WeekBars'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { addDays, firstDayOf, todayIn } from '@/lib/days'
import { workoutName } from '@/lib/deletes'
import { groupDigits, usePrivacyMask } from '@/lib/format/health'
import type { IconName } from '@/lib/icons'
import { useApiQuery } from '@/lib/query/useApiQuery'
import {
  averageLine, barsLabel, dailyTargetLine, daysNotLogged, FOOTNOTE, foodFigure, goalDots, isWeekStart, longRange, screenRange, spoken, waitingInWeek,
  waitingLine, weekBars, weekPath, weekTitle, weighInsLine, weightDetail, weightFigure, workoutDetail, workoutFigure, workoutItemLine,
} from '@/lib/weekReview'
import { NOT_ENOUGH_WEEK, weekNutrients } from '@/lib/nutrients/average'
import { KIND_LOOK } from '@/lib/workout/kindLook'
import { useConnectivity } from '@/store/connectivity'
import { useOutbox } from '@/store/outbox'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import type { ChipTint } from '@/theme/gradients'
import { colors, radius, spacing } from '@/theme'

/** Text is held at twice its size, as on the card; the bars and dots keep theirs. */
const MAX_SCALE = 2

function Head({ icon, tint, label }: { icon: IconName; tint: ChipTint; label: string }) {
  return (
    <View style={styles.head}>
      <Icon name={icon} size={17} containerSize={34} containerRadius={11} container="square" gradient={tint} />
      <Caps header maxFontSizeMultiplier={MAX_SCALE}>{label}</Caps>
    </View>
  )
}

function Week({ r, masked, today, timeZone }: { r: WeekReview; masked: boolean; today: string; timeZone: string }) {
  const waiting = waitingInWeek(useOutbox((s) => s.items), r, timeZone)
  const peek = () => masked && useSettings.getState().peek()
  const { bars, targetShare } = weekBars(r, masked)
  const dots = goalDots(r, masked)
  const unlogged = daysNotLogged(r)
  const weight = weightDetail(r, masked)
  const user = useSession((s) => s.user)
  const nutrients = weekNutrients(r, masked, user ? firstDayOf(user, timeZone) : null, user?.nutrientTargetKinds)
  const lines = (...texts: (string | null)[]) => texts.filter(Boolean).join('. ')
  return (
    <>
      {waiting > 0 && (
        <View style={styles.waiting}>
          <Icon name="offline" size={16} color="info" />
          <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" weight="semibold" color="info" style={styles.flex}>{waitingLine(waiting)}</AppText>
        </View>
      )}

      <PressableScale onPress={peek} disabled={!masked} scaleTo={0.98} haptic={masked} accessibilityHint={masked ? 'Shows the figures for a moment' : undefined}>
        <Card style={styles.card}>
          <Head icon="meal" tint="orange" label="Food" />
          <View accessible accessibilityLabel={spoken(lines(foodFigure(r, masked), averageLine(r), dailyTargetLine(r, masked)))}>
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="lg" weight="black">{foodFigure(r, masked)}</AppText>
            {!!averageLine(r) && <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" weight="semibold" color="inkDim">{averageLine(r)}</AppText>}
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" weight="semibold" color="inkDim">{dailyTargetLine(r, masked)}</AppText>
          </View>
          <WeekBars
            bars={bars}
            targetShare={targetShare}
            targetLabel={r.goals.kcalTarget === null ? null : masked ? '•••' : groupDigits(r.goals.kcalTarget)}
            label={barsLabel(r, masked)}
          />
          {!!unlogged && <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" color="inkDim">{unlogged}</AppText>}
        </Card>
      </PressableScale>

      {nutrients && (
        // SNW-67 design 10.1: averages over the week's fully tracked days, no comparison words.
        <PressableScale onPress={peek} disabled={!masked} scaleTo={0.98} haptic={masked}>
          <Card style={styles.card}>
            <Head icon="sparkles" tint="amber" label="Nutrients" />
            {!nutrients.enough
              ? <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" weight="semibold" color="inkDim">{NOT_ENOUGH_WEEK}</AppText>
              : nutrients.rows.map((row, i) => (
                  <View key={row.key} style={[styles.nutrient, i > 0 && styles.divider]} accessible accessibilityLabel={spoken(row.label)}>
                    <View style={styles.nutrientHead}>
                      <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" weight="bold">{row.name}</AppText>
                      {!!row.target && <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" weight="semibold" color="inkDim">{row.target}</AppText>}
                    </View>
                    <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" weight="black">{row.value}</AppText>
                    <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" color="inkDim">{row.line}</AppText>
                  </View>
                ))}
          </Card>
        </PressableScale>
      )}

      <PressableScale onPress={peek} disabled={!masked} scaleTo={0.98} haptic={masked}>
        <Card style={styles.card}>
          <Head icon="workout" tint="green" label="Workouts" />
          <View accessible accessibilityLabel={spoken(lines(workoutFigure(r, masked), r.workouts.count > 0 || masked ? workoutDetail(r, masked) : null))}>
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="lg" weight="black">{workoutFigure(r, masked)}</AppText>
            {!!dots && (
              <View style={styles.dots}>
                {dots.map((on, i) => <View key={i} style={[styles.dot, on && styles.dotOn]} />)}
              </View>
            )}
            {(r.workouts.count > 0 || masked) && <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" weight="semibold" color="inkDim">{workoutDetail(r, masked)}</AppText>}
          </View>
        </Card>
      </PressableScale>

      {r.workouts.items.length > 0 && (
        <Card padded={false}>
          {r.workouts.items.map((w, i) => {
            const look = KIND_LOOK[w.kind]
            return (
              <View key={`${w.day}-${i}`} style={[styles.item, i > 0 && styles.divider]} accessible accessibilityLabel={spoken(`${workoutName(w)}, ${workoutItemLine(w, masked)}`)}>
                <Icon name={look.icon} size={17} containerSize={34} containerRadius={11} container="square" gradient={look.tint} />
                <View style={styles.flex}>
                  <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" weight="bold">{workoutName(w)}</AppText>
                  <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" color="inkDim">{workoutItemLine(w, masked)}</AppText>
                </View>
              </View>
            )
          })}
        </Card>
      )}

      <PressableScale onPress={peek} disabled={!masked} scaleTo={0.98} haptic={masked}>
        <Card style={styles.card}>
          <Head icon="weight" tint="blue" label="Weight" />
          <View accessible accessibilityLabel={spoken(lines(weightFigure(r, masked), weight, r.weight.weighIns > 0 ? weighInsLine(r.weight.weighIns) : null))}>
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="lg" weight="black">{weightFigure(r, masked)}</AppText>
            {!!weight && <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" weight="semibold" color="inkDim">{weight}</AppText>}
            {r.weight.weighIns > 0 && <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" weight="semibold" color="inkDim">{weighInsLine(r.weight.weighIns)}</AppText>}
          </View>
          <PressableScale onPress={() => router.navigate('/progress')} scaleTo={0.98} style={styles.link} accessibilityRole="link">
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" weight="bold" color="primary" style={styles.flex}>Weight on Progress</AppText>
            <Icon name="chevronRight" size={18} color="primary" />
          </PressableScale>
        </Card>
      </PressableScale>

      <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" color="inkDim" style={styles.footnote}>{FOOTNOTE}</AppText>
    </>
  )
}

// The week (SNW-66, mockups-weekly/detail.html): one closed week, Monday to Sunday in the
// account's zone, read by its Monday. Every figure goes through formatHealth; the eye peeks.
export default function WeekReviewScreen() {
  const { start } = useLocalSearchParams<{ start?: string }>()
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const offline = useConnectivity((s) => s.offline)
  const today = todayIn(timeZone)
  const valid = isWeekStart(start)
  const { data, loading, error, refetch, fromCache } = useApiQuery<WeekReview>(valid ? weekPath(start) : null)
  const title = valid ? weekTitle(start, today, data?.state) : 'Weekly review'
  const subtitle = data ? screenRange(data) : valid ? longRange(start, addDays(start, 6)) : undefined

  return (
    <ScreenScaffold title={title} subtitle={subtitle} back strip={<StatusStrip fromCache={fromCache} />} onRefresh={valid ? refetch : undefined}>
      <View style={styles.gap}>
        {!valid && <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" color="inkDim">This week can't be opened.</AppText>}
        {error && !data && (
          <Card style={styles.card}>
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" weight="bold">{offline ? 'Needs a connection' : error}</AppText>
            {offline && <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" color="inkDim">This week isn't saved on this phone yet.</AppText>}
            <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />
          </Card>
        )}
        {loading && !data && <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" color="inkDim">Loading the week...</AppText>}
        {data && data.state === 'empty' && (
          <Card style={[styles.card, styles.empty]}>
            <Icon name="review" size={22} containerSize={44} containerRadius={14} container="square" gradient="violet" />
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="sm" weight="bold">Nothing logged that week</AppText>
            <AppText maxFontSizeMultiplier={MAX_SCALE} size="xs" color="inkDim" style={styles.center}>
              No meals, workouts or weigh-ins from {longRange(data.week.start, data.week.end)}. Entries you add for those days show here.
            </AppText>
          </Card>
        )}
        {data && data.state !== 'empty' && <Week r={data} masked={masked} today={today} timeZone={timeZone} />}
      </View>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.lg },
  card: { gap: spacing.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xs },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dots: { flexDirection: 'row', gap: spacing.xs, marginVertical: spacing.xs },
  dot: { width: 22, height: 6, borderRadius: radius.full, backgroundColor: colors.track },
  dotOn: { backgroundColor: colors.success },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  nutrient: { gap: 2, paddingVertical: spacing.sm },
  nutrientHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: spacing.sm },
  link: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginTop: spacing.xs },
  footnote: { paddingHorizontal: spacing.xs },
  empty: { alignItems: 'center' },
  center: { textAlign: 'center' },
})
