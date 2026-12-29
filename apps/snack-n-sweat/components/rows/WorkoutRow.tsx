import { StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import type { Workout } from '@snack-n-sweat/types'
import { workoutName } from '@/lib/deletes'
import { groupDigits, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { timeIn } from '@/lib/today'
import { KIND_LOOK } from '@/lib/workout/kindLook'
import { colors, spacing } from '@/theme'

type Props = { workout: Workout; timeZone: string; onPress?: () => void; first?: boolean }

// One logged workout on Today (mockup 05, The week): name and time, minutes and effort, and the
// estimate made when it was saved ("~290 kcal burned").
export default function WorkoutRow({ workout, timeZone, onPress, first = false }: Props) {
  const masked = usePrivacyMask()
  const name = workoutName(workout)
  const time = timeIn(workout.at, timeZone)
  const burned = workout.kcalBurned === null ? 'No estimate' : masked ? '~••• kcal' : `~${groupDigits(workout.kcalBurned)} kcal`
  const spoken = workout.kcalBurned === null ? 'no estimate' : masked ? HIDDEN_LABEL : `estimated ${workout.kcalBurned} kilocalories`
  const look = KIND_LOOK[workout.kind]
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.985}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${name}, ${workout.minutes} minutes at ${time}, ${workout.effort}, ${spoken}`}
      style={[styles.row, !first && styles.divider]}
    >
      <Icon name={look.icon} size={17} containerSize={34} containerRadius={11} container="square" gradient={look.tint} />
      <View style={styles.text}>
        <AppText size="sm" weight="bold" numberOfLines={1}>
          {name} <AppText size="xs" color="inkDim">· {time}</AppText>
        </AppText>
        <AppText size="xs" color="inkDim">{workout.minutes} min · {workout.effort}</AppText>
      </View>
      <View style={styles.right}>
        <AppText size="sm" weight="black" color={workout.kcalBurned === null ? 'inkDim' : 'ink'}>{burned}</AppText>
        {workout.kcalBurned !== null && <AppText size="xs" color="inkDim">burned</AppText>}
      </View>
    </PressableScale>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, paddingHorizontal: 16, minHeight: 60 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  text: { flex: 1, gap: 1 },
  right: { alignItems: 'flex-end' },
})
