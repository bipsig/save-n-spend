import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { longRange, pastWeekLabel } from '@/lib/weekReview'
import { addDays } from '@/lib/days'
import { colors, spacing } from '@/theme'

// One past week in Weekly reviews (Progress) and All weeks: dates only, nothing fetched until
// it's opened, as Save n Spend's review history.
export default function WeekRow({ start, today, first }: { start: string; today: string; first: boolean }) {
  return (
    <PressableScale
      onPress={() => router.push({ pathname: '/week-review', params: { start } })}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${pastWeekLabel(start, today).replace(' · ', ', ')}. ${longRange(start, addDays(start, 6))}`}
      style={[styles.row, !first && styles.divider]}
    >
      <Icon name="review" size={17} containerSize={34} containerRadius={11} container="square" gradient="violet" />
      <AppText size="sm" weight="bold" style={styles.flex}>{pastWeekLabel(start, today)}</AppText>
      <Icon name="chevronRight" size={18} color="inkDim" />
    </PressableScale>
  )
}

/** The list's last row: "All weeks", "since 23 Nov". */
export function AllWeeksRow({ since }: { since: string }) {
  return (
    <PressableScale onPress={() => router.push('/week-reviews')} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`All weeks, since ${since}`} style={[styles.row, styles.divider]}>
      <AppText size="sm" weight="bold" color="primary" style={styles.flex}>All weeks</AppText>
      <View style={styles.since}>
        <AppText size="xs" color="inkDim">since {since}</AppText>
        <Icon name="chevronRight" size={18} color="primary" />
      </View>
    </PressableScale>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  since: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
})
