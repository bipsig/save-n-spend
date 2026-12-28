import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import Fab from '@/components/ui/Fab'
import { openForEdit } from '@/lib/food/editing'
import { useConnectivity } from '@/store/connectivity'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { mealKey } from '@/lib/deletes'
import MealRow from '@/components/rows/MealRow'
import StatusStrip from '@/components/shell/StatusStrip'
import TabHeader from '@/components/shell/TabHeader'
import { AppText } from '@/components/ui/AppText'
import type { Meal, Page } from '@snack-n-sweat/types'
import { addDays, todayIn } from '@/lib/days'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { dayHeading, mealsInOrder } from '@/lib/today'
import { useSession } from '@/store/session'
import { caps, radius, spacing, useColors } from '@/theme'

// The last seven days of meals, newest day first.
export default function Food() {
  const c = useColors()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const paused = useConnectivity((s) => s.paused)
  const to = todayIn(timeZone)
  const { data, error, refetch, fromCache } = useApiQuery<Page<Meal>>(`/meals?from=${addDays(to, -6)}&to=${to}&limit=100`)
  const pending = usePendingDeletes((p) => p.keys)
  const byDay = new Map<string, Meal[]>()
  for (const meal of (data?.items ?? []).filter((m) => !pending.has(mealKey(m._id)))) byDay.set(meal.day, [...(byDay.get(meal.day) ?? []), meal])

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void refetch()} tintColor={c.primary} />}>
        <TabHeader title="Food" overline="Last 7 days" />
        <StatusStrip fromCache={fromCache} />
        {error && !data && <AppText size="sm" weight="bold" color="danger">{error}</AppText>}
        {data && byDay.size === 0 && <AppText size="sm" color="gray700">No meals in the last 7 days.</AppText>}
        {[...byDay.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([day, meals]) => (
          <View key={day} style={styles.gapSm}>
            <AppText weight="bold" color="inkDim" style={[caps.md, styles.caps]} accessibilityRole="header">{day === to ? 'Today' : dayHeading(day)}</AppText>
            <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line }]}>
              {mealsInOrder(meals).map((meal) => (
                <MealRow key={meal._id} meal={meal} timeZone={timeZone} onPress={paused ? undefined : () => { openForEdit(meal); router.push('/food-entry') }} />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
      {!paused && <Fab label="Add a meal" onPress={() => router.push('/food-entry')} />}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.lg, paddingBottom: 120 },
  gapSm: { gap: spacing.sm },
  caps: { textTransform: 'uppercase' },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
})
