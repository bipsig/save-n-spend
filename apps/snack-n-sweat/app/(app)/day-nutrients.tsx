import { useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import Card from '@/components/data/Card'
import NutrientRow from '@/components/nutrients/NutrientRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import IconButton from '@/components/ui/IconButton'
import PressableScale from '@/components/ui/PressableScale'
import SectionHeader from '@/components/ui/SectionHeader'
import type { DayReply, ListReply, MyFood } from '@snack-n-sweat/types'
import { addDays, todayIn } from '@/lib/days'
import { HIDDEN_LABEL, healthText, usePrivacyMask } from '@/lib/format/health'
import { SECTIONS } from '@/lib/nutrients/list'
import { kindOf } from '@/lib/nutrients/targets'
import { dayMissLine, dayReads, dayTrackingLine, nutrientRow, shownDay, stacks, withPreview } from '@/lib/nutrients/view'
import { pendingMeals, ringNote } from '@/lib/pendingDay'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useFoodTable } from '@/lib/tables'
import { dayHeading } from '@/lib/today'
import { useOutbox } from '@/store/outbox'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { spacing } from '@/theme'

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/

// Day nutrients (SNW-67 design 9.3, mockup trend.html): the day's 34 by section, each with the
// day's figure, its target if set and "at least" where part of it isn't known. Chevrons move a
// day. The figures are GET /day's (today's through the same read as Today); a queued meal adds
// the phone's preview and says so. A row opens that nutrient's page (batch 4).
export default function DayNutrients() {
  const masked = usePrivacyMask()
  const stacked = stacks(useWindowDimensions().fontScale)
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const sessionKinds = useSession((s) => s.user?.nutrientTargetKinds)
  const today = todayIn(timeZone)
  const asked = useLocalSearchParams<{ date?: string }>().date
  const [date, setDate] = useState(asked && DAY_KEY.test(asked) && asked <= today ? asked : today)
  const todays = useApiQuery<DayReply>(date === today ? '/day' : null)
  const reads = dayReads(date, today, todays)
  const dated = useApiQuery<DayReply>(reads.dated)
  const { data: served, loading, error, refetch, fromCache } = reads.dated ? dated : todays
  const deleting = usePendingDeletes((p) => p.keys)
  const outbox = useOutbox((s) => s.items)
  const foods = useFoodTable((t) => t.value)

  const kept = served ? served.meals.filter((m) => !deleting.has(`meal:${m._id}`)) : []
  const waiting = served ? pendingMeals(outbox, timeZone, served.meals).filter((m) => m.day === date) : []
  const { data: mine } = useApiQuery<ListReply<MyFood>>(waiting.length ? '/my-foods' : null)
  const queued = waiting.map((m) => withPreview(m, foods, mine?.items))
  const meals = [...kept, ...queued]
  const day = served ? shownDay(served.nutrients, served.meals, meals) : null
  const targets = served?.nutrients?.targets ?? {}
  const kinds = served?.nutrients?.targetKinds ?? sessionKinds
  // Q12: a finished day says under or over your target, never "left".
  const finished = date < today
  const kcal = meals.reduce((s, m) => s + m.kcal, 0)
  const tracking = dayTrackingLine(kept)
  const peek = () => masked && useSettings.getState().peek()
  const label = date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : dayHeading(date)

  return (
    <ScreenScaffold title="Nutrients" subtitle={`${dayHeading(date)} · estimates`} back strip={<StatusStrip fromCache={fromCache} />} onRefresh={refetch}>
      <View style={styles.days}>
        <IconButton icon="chevronLeft" onPress={() => setDate(addDays(date, -1))} accessibilityRole="button" accessibilityLabel="The day before" />
        <AppText size="md" weight="bold" style={styles.dayLabel} accessibilityRole="header">{label}</AppText>
        <IconButton icon="chevronRight" onPress={() => setDate(addDays(date, 1))} disabled={date >= today} accessibilityRole="button" accessibilityLabel="The day after" />
      </View>

      {error && !served && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
      {loading && !served && <AppText size="sm" color="inkDim">Loading the day...</AppText>}
      {served && !day && <AppText size="sm" color="inkDim">Nutrients aren't available from the server yet.</AppText>}
      {served && day && meals.length === 0 && <AppText size="sm" color="inkDim">Nothing logged on this day.</AppText>}
      {served && day && meals.length > 0 && (
        <PressableScale onPress={peek} disabled={!masked} scaleTo={0.99} haptic={masked} style={styles.gap} accessible={false} accessibilityHint={masked ? 'Shows the figures for a moment' : undefined}>
          {(!!tracking || queued.length > 0) && (
            <View>
              {!!tracking && <AppText size="xs" weight="semibold" color="inkDim">{tracking}</AppText>}
              {queued.length > 0 && <AppText size="xs" weight="semibold" color="info">{ringNote(queued.length)}</AppText>}
            </View>
          )}
          {SECTIONS.map((section, s) => (
            <View key={section.title} style={styles.section}>
              <SectionHeader label={section.title} />
              <Card padded={false}>
                {s === 0 && (
                  <NutrientRow first name="Calories" value={healthText(kcal, 'kcal', masked)} stacked={stacked} accessibilityLabel={masked ? `Calories, ${HIDDEN_LABEL}` : `Calories, about ${kcal} kilocalories`} />
                )}
                {section.keys.map((key, i) => {
                  const row = nutrientRow(key, day.n, day.miss, targets[key], masked, { kind: kindOf(key, kinds), finished })
                  const missing = dayMissLine(day.miss, key)
                  const sub = [row.left, missing].filter(Boolean).join(' · ') || null
                  return (
                    <NutrientRow
                      key={key}
                      first={s !== 0 && i === 0}
                      name={row.name}
                      value={row.value}
                      sub={sub}
                      bar={row.bar}
                      stacked={stacked}
                      accessibilityLabel={missing ? `${row.label}, ${missing}` : row.label}
                      onPress={() => router.push({ pathname: '/nutrient/[key]', params: { key } })}
                      hint="Shows it day by day"
                    />
                  )
                })}
              </Card>
            </View>
          ))}
          <AppText size="xs" color="inkDim">Estimates from USDA figures and Snack n Sweat recipes. A recipe's vitamins can read high: they're worked out from raw ingredients.</AppText>
        </PressableScale>
      )}
      {error && <Button label="Try again" variant="secondary" size="sm" onPress={() => void refetch()} />}
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dayLabel: { flex: 1, textAlign: 'center' },
  gap: { gap: spacing.lg },
  section: { gap: spacing.sm },
})
