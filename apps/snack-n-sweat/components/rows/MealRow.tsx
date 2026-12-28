import { Pressable, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import type { Meal } from '@snack-n-sweat/types'
import { formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { itemsLine, SLOT_LABEL, timeIn } from '@/lib/today'
import { slotGradients, spacing } from '@/theme'

type Props = { meal: Meal; timeZone: string; onPress?: () => void }

// One logged meal: slot and time, its items in one line, its kcal. Food names stay visible in
// privacy mode, as transaction titles do in Save n Spend; only the figure is masked.
export default function MealRow({ meal, timeZone, onPress }: Props) {
  const masked = usePrivacyMask()
  const time = timeIn(meal.eatenAt, timeZone)
  const items = itemsLine(meal)
  const kcal = formatHealth(meal.kcal, 'kcal')
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${SLOT_LABEL[meal.slot]} at ${time}, ${items}, ${masked ? HIDDEN_LABEL : `about ${meal.kcal} kilocalories`}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <LinearGradient colors={[...slotGradients[meal.slot]]} style={styles.chip}>
        <Icon name="meal" size={16} color="onBrand" />
      </LinearGradient>
      <View style={styles.text}>
        <AppText size="sm" weight="bold" numberOfLines={1}>
          {SLOT_LABEL[meal.slot]} <AppText size="xs" color="inkDim">· {time}</AppText>
        </AppText>
        <AppText size="xs" color="gray700" numberOfLines={1}>{items}</AppText>
      </View>
      <AppText size="sm" weight="black">{kcal}</AppText>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 52 },
  chip: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 1 },
})
