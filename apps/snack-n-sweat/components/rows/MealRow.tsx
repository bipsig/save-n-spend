import { StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import type { Meal } from '@snack-n-sweat/types'
import { formatHealth, HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { itemsLine, SLOT_LABEL, timeIn } from '@/lib/today'
import { colors, slotTints, spacing } from '@/theme'

/** `pending`: waiting in the offline queue (SNW-55), so the line starts "Waiting to sync". */
type Props = { meal: Meal; timeZone: string; onPress?: () => void; first?: boolean; pending?: boolean }

// One logged meal: slot and time, its items in one line, its kcal. Food names stay visible in
// privacy mode, as transaction titles do in Save n Spend; only the figure is masked. Rows share
// one glass card, a hairline between them.
export default function MealRow({ meal, timeZone, onPress, first = false, pending = false }: Props) {
  const masked = usePrivacyMask()
  const time = timeIn(meal.eatenAt, timeZone)
  const items = itemsLine(meal)
  const kcal = formatHealth(meal.kcal, 'kcal')
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.985}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${SLOT_LABEL[meal.slot]} at ${time}, ${pending ? 'waiting to sync, ' : ''}${items}, ${masked ? HIDDEN_LABEL : `about ${meal.kcal} kilocalories`}`}
      style={[styles.row, !first && styles.divider]}
    >
      <Icon name="meal" size={17} containerSize={34} containerRadius={11} container="square" gradient={slotTints[meal.slot]} />
      <View style={styles.text}>
        <AppText size="sm" weight="bold" numberOfLines={1}>
          {SLOT_LABEL[meal.slot]} <AppText size="xs" color="inkDim">· {time}</AppText>
        </AppText>
        <AppText size="xs" color="inkDim" numberOfLines={1}>
          {pending && <AppText size="xs" weight="bold" color="info">Waiting to sync · </AppText>}
          {items}
        </AppText>
      </View>
      <AppText size="sm" weight="black">{kcal}</AppText>
    </PressableScale>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, paddingHorizontal: 16, minHeight: 60 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  text: { flex: 1, gap: 1 },
})
