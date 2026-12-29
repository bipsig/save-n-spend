import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import MealRow from '@/components/rows/MealRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import { AppText } from '@/components/ui/AppText'
import Fab from '@/components/ui/Fab'
import SectionHeader from '@/components/ui/SectionHeader'
import type { Meal, Page } from '@snack-n-sweat/types'
import { addDays, todayIn } from '@/lib/days'
import { mealKey } from '@/lib/deletes'
import { openForEdit } from '@/lib/food/editing'
import { formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { isPending, pendingMeals } from '@/lib/pendingDay'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { dayHeading, mealsInOrder } from '@/lib/today'
import { useConnectivity } from '@/store/connectivity'
import { useOutbox } from '@/store/outbox'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useSession } from '@/store/session'
import { spacing } from '@/theme'

// The last seven days of meals, newest day first, each day's total on its header.
export default function Food() {
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const paused = useConnectivity((s) => s.paused)
  const to = todayIn(timeZone)
  const { data, error, refetch, fromCache } = useApiQuery<Page<Meal>>(`/meals?from=${addDays(to, -6)}&to=${to}&limit=100`)
  const pending = usePendingDeletes((p) => p.keys)
  // Meals waiting in the offline queue show in their day with "Waiting to sync" (SNW-55).
  const outbox = useOutbox((s) => s.items)
  const served = (data?.items ?? []).filter((m) => !pending.has(mealKey(m._id)))
  const queued = pendingMeals(outbox, timeZone, served).filter((m) => m.day >= addDays(to, -6) && m.day <= to)
  const byDay = new Map<string, Meal[]>()
  for (const meal of [...served, ...queued]) byDay.set(meal.day, [...(byDay.get(meal.day) ?? []), meal])

  return (
    <ScreenScaffold
      title="Food"
      subtitle="Last 7 days"
      strip={<StatusStrip fromCache={fromCache} />}
      onRefresh={refetch}
      floating={!paused && <Fab label="Add a meal" onPress={() => router.push('/food-entry')} />}
    >
      {error && !data && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
      {data && byDay.size === 0 && <AppText size="sm" color="inkDim">No meals in the last 7 days.</AppText>}
      {[...byDay.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([day, meals]) => {
        const total = meals.reduce((sum, m) => sum + m.kcal, 0)
        return (
          <View key={day} style={styles.day}>
            <SectionHeader
              label={day === to ? 'Today' : dayHeading(day)}
              detail={formatHealth(total, 'kcal')}
              detailLabel={masked ? `Total, ${HIDDEN_LABEL}` : `Total, about ${total} kilocalories`}
            />
            <Card padded={false}>
              {mealsInOrder(meals).map((meal, i) => (
                <MealRow key={meal._id} meal={meal} first={i === 0} timeZone={timeZone} pending={isPending(meal)} onPress={paused || isPending(meal) ? undefined : () => { openForEdit(meal); router.push('/food-entry') }} />
              ))}
            </Card>
          </View>
        )
      })}
      {/* Room for the FAB over the last row. */}
      <View style={styles.fabRoom} />
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  day: { gap: spacing.sm },
  fabRoom: { height: 64 },
})
