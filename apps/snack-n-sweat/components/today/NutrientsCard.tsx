import { StyleSheet, View, useWindowDimensions } from 'react-native'
import type { DayNutrients, Nutrients, TargetKinds } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import NutrientRow from '@/components/nutrients/NutrientRow'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import SectionHeader from '@/components/ui/SectionHeader'
import { NUTRIENT_COUNT } from '@/lib/nutrients/list'
import { kindOf } from '@/lib/nutrients/targets'
import { nutrientRow, stacks, todayKeys } from '@/lib/nutrients/view'
import { ringNote } from '@/lib/pendingDay'
import { colors } from '@/theme'

type Props = {
  day: Omit<DayNutrients, 'targets'>
  targets: Nutrients
  /** Each target's kind (SNW-113): the reply's, else the session's; a missing one reads its default. */
  kinds: TargetKinds | undefined
  /** "1 meal not tracked · 1 meal partly tracked", or null. */
  tracking: string | null
  /** Queued meals whose preview is in the figures. */
  waiting: number
  masked: boolean
  onPeek: () => void
  /** Opens Day nutrients; undefined while the server is paused. */
  onOpen?: () => void
}

// "Nutrients today" (SNW-67 design 9.1, option B): a data card under the tiles, not a note card,
// so the note stack's two-card cap doesn't count it. Up to 6 rows, then the day's full list.
// With privacy on, a tap on the rows peeks, as the hero does.
export default function NutrientsCard({ day, targets, kinds, tracking, waiting, masked, onPeek, onOpen }: Props) {
  const stacked = stacks(useWindowDimensions().fontScale)
  return (
    <>
      <SectionHeader label="Nutrients today" detail="Estimates" />
      <Card padded={false}>
        <PressableScale onPress={onPeek} disabled={!masked} scaleTo={0.98} haptic={masked} accessible={masked} accessibilityLabel={masked ? 'Nutrients today, hidden' : undefined} accessibilityHint={masked ? 'Shows the figures for a moment' : undefined}>
          {todayKeys(targets).map((key, i) => {
            const row = nutrientRow(key, day.n, day.miss, targets[key], masked, { kind: kindOf(key, kinds), finished: false })
            return <NutrientRow key={key} first={i === 0} name={row.name} value={row.value} sub={row.left} bar={row.bar} stacked={stacked} accessibilityLabel={row.label} />
          })}
        </PressableScale>
        {(!!tracking || waiting > 0) && (
          <View style={[styles.notes, styles.divider]}>
            {!!tracking && <AppText size="xs" weight="semibold" color="inkDim">{tracking}</AppText>}
            {waiting > 0 && <AppText size="xs" weight="semibold" color="info">{ringNote(waiting)}</AppText>}
          </View>
        )}
        {onOpen && (
          <PressableScale onPress={onOpen} scaleTo={0.97} style={[styles.link, styles.divider]} accessibilityRole="link" accessibilityLabel={`All ${NUTRIENT_COUNT} nutrients today`}>
            <AppText size="sm" weight="bold" color="primary">All {NUTRIENT_COUNT} nutrients</AppText>
            <Icon name="chevronRight" size={16} color="primary" />
          </PressableScale>
        )}
      </Card>
    </>
  )
}

const styles = StyleSheet.create({
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  notes: { paddingVertical: 10, paddingHorizontal: 16, gap: 2 },
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2, paddingVertical: 12, paddingHorizontal: 16 },
})
