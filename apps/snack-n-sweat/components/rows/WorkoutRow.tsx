import { Pressable, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import type { Workout } from '@snack-n-sweat/types'
import { workoutName } from '@/lib/deletes'
import { groupDigits, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { timeIn } from '@/lib/today'
import { gradients, spacing } from '@/theme'

type Props = { workout: Workout; timeZone: string; onPress?: () => void }

// One logged workout on Today (mockup 05, The week): name and minutes, time and effort, and the
// estimate made when it was saved ("~290 kcal").
export default function WorkoutRow({ workout, timeZone, onPress }: Props) {
  const masked = usePrivacyMask()
  const name = workoutName(workout)
  const time = timeIn(workout.at, timeZone)
  const burned = workout.kcalBurned === null ? 'No estimate' : masked ? '~••• kcal' : `~${groupDigits(workout.kcalBurned)} kcal`
  const spoken = workout.kcalBurned === null ? 'no estimate' : masked ? HIDDEN_LABEL : `estimated ${workout.kcalBurned} kilocalories`
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${name}, ${workout.minutes} minutes at ${time}, ${workout.effort}, ${spoken}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <LinearGradient colors={[...gradients.brand]} style={styles.chip}>
        <Icon name="workout" size={16} color="onBrand" />
      </LinearGradient>
      <View style={styles.text}>
        <AppText size="sm" weight="bold" numberOfLines={1}>{name} · {workout.minutes} min</AppText>
        <AppText size="xs" color="gray700">{time} · {workout.effort}</AppText>
      </View>
      <AppText size="sm" weight="black" color={workout.kcalBurned === null ? 'inkDim' : 'ink'}>{burned}</AppText>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 52 },
  chip: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 1 },
})
