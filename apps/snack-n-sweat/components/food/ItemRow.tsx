import { StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import Caps from '@/components/ui/Caps'
import PressableScale from '@/components/ui/PressableScale'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { portionLine, sourceLine, SOURCE_TAG, type DraftItem } from '@/lib/food/items'
import { guessCheck, guessCheckLine } from '@/lib/food/mealReader'
import { colors, radius, spacing } from '@/theme'

type Props = { item: DraftItem; onPress: () => void; first?: boolean }

// One parsed item (mockup 03, state 2): name, portion and grams, where the figure came from, kcal.
// Rows share one glass card, a hairline between them.
export default function ItemRow({ item, onPress, first = false }: Props) {
  usePrivacyMask()
  const tag = SOURCE_TAG[item.source]
  const from = sourceLine(item)
  const off = item.unmatched ? null : guessCheck(item)
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityLabel={item.unmatched ? `${item.name}, not in the list yet, pick a dish` : `${item.name}, ${portionLine(item)}, ${formatHealth(item.kcal, 'kcal')}${tag ? `, ${tag}` : ''}. Edit`}
      style={[styles.row, !first && styles.divider]}
    >
      <View style={styles.text}>
        <View style={styles.title}>
          <AppText size="sm" weight="bold">{item.name[0].toUpperCase() + item.name.slice(1)}</AppText>
          {tag && !item.unmatched && (
            <View style={styles.tag}>
              <Caps size="sm" weight="black" color="primary" style={styles.tagText}>{tag}</Caps>
            </View>
          )}
        </View>
        {item.unmatched ? (
          <AppText size="xs" weight="bold" color="warning">Not in the list yet · tap to fix</AppText>
        ) : (
          <>
            <AppText size="xs" color="inkDim">{portionLine(item)}</AppText>
            {from && <AppText size="xs" color="inkDim" numberOfLines={1}>{from}</AppText>}
            {item.portionGuessed && <AppText size="xs" color="warning">Portion guessed, check the grams</AppText>}
            {item.portionChecked && <AppText size="xs" color="warning">Portion checked, check the grams</AppText>}
            {off && <AppText size="xs" color="warning">{guessCheckLine(off)}</AppText>}
            {item.unitNotUsed && <AppText size="xs" color="warning">No {item.unitNotUsed} portion for {item.name}, check the amount</AppText>}
          </>
        )}
      </View>
      {!item.unmatched && <AppText size="sm" weight="black">{formatHealth(item.kcal, 'kcal')}</AppText>}
    </PressableScale>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, paddingHorizontal: 16 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  text: { flex: 1, gap: 2 },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  tagText: { fontSize: 10.5, letterSpacing: 0.6 },
  tag: { borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: colors.primarySoft },
})
