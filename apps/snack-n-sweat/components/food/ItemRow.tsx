import { Pressable, StyleSheet, View } from 'react-native'
import { AppText } from '@/components/ui/AppText'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { portionLine, SOURCE_TAG, type DraftItem } from '@/lib/food/items'
import { radius, spacing, useColors } from '@/theme'

type Props = { item: DraftItem; onPress: () => void }

// One parsed item (mockup 03, state 2): name, portion and grams, where the figure came from, kcal.
export default function ItemRow({ item, onPress }: Props) {
  const c = useColors()
  usePrivacyMask()
  const tag = SOURCE_TAG[item.source]
  const from = item.source === 'usda' ? (item.foodName ? `USDA · ${item.foodName}` : 'USDA') : item.source === 'recipe' ? 'Snack n Sweat recipe' : null
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={item.unmatched ? `${item.name}, not in the list yet, pick a dish` : `${item.name}, ${portionLine(item)}, ${formatHealth(item.kcal, 'kcal')}${tag ? `, ${tag}` : ''}. Edit`}
      style={({ pressed }) => [styles.row, { borderBottomColor: c.lineSoft }, pressed && { opacity: 0.7 }]}
    >
      <View style={styles.text}>
        <View style={styles.title}>
          <AppText size="sm" weight="bold">{item.name[0].toUpperCase() + item.name.slice(1)}</AppText>
          {tag && !item.unmatched && (
            <View style={[styles.tag, { backgroundColor: c.primarySoft }]}>
              <AppText size="xs" weight="bold" color="primary" style={styles.tagText}>{tag}</AppText>
            </View>
          )}
        </View>
        {item.unmatched ? (
          <AppText size="xs" weight="bold" color="warning">Not in the list yet · tap to fix</AppText>
        ) : (
          <>
            <AppText size="xs" color="gray700">{portionLine(item)}</AppText>
            {from && <AppText size="xs" color="inkDim" numberOfLines={1}>{from}</AppText>}
            {item.portionGuessed && <AppText size="xs" color="warning">Portion guessed, check the grams</AppText>}
            {item.unitNotUsed && <AppText size="xs" color="warning">No {item.unitNotUsed} portion for {item.name}, check the amount</AppText>}
          </>
        )}
      </View>
      {!item.unmatched && <AppText size="sm" weight="black">{formatHealth(item.kcal, 'kcal')}</AppText>}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1 },
  text: { flex: 1, gap: 2 },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  tag: { borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1 },
  tagText: { fontSize: 10.5, letterSpacing: 0.6, textTransform: 'uppercase' },
})
