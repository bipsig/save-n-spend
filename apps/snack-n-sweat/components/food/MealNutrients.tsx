import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import type { Meal, MealItemBody, MyFood } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import NutrientsSheet from '@/components/nutrients/NutrientsSheet'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import type { FoodIndex } from '@/lib/api/data/findFood'
import { savedNutrients } from '@/lib/food/nutrients'
import { mealLine, noFiguresLine, previewMeal, sameItems, untrackedLine, untrackedReason } from '@/lib/nutrients/view'
import { spacing } from '@/theme'

type Props = {
  /** The rows on the entry screen. */
  items: MealItemBody[]
  /** The saved meal being edited, as it was opened. */
  opened: Meal | null
  index: FoodIndex | null
  /** The user's own figures, for a `mine` item's preview. */
  mine: readonly MyFood[]
  /** "Lunch". */
  slot: string
  masked: boolean
}

// The line under a meal's total (design 9.2): the server's figures while the saved meal's items
// are unchanged, else the phone's preview of what the server will work out. No preview without
// a v2 food table: nothing shows rather than a figure the phone can't back.
export default function MealNutrients({ items, opened, index, mine, slot, masked }: Props) {
  const [open, setOpen] = useState(false)
  const unchanged = !!opened && sameItems(opened.items, items)
  const saved = unchanged && opened ? savedNutrients(opened) : null
  const meal = saved && opened ? { items: opened.items, nutrients: saved } : unchanged ? null : previewMeal(items, index, mine)

  if (unchanged && !saved) {
    // Saved before nutrients: its items still have food ids and grams, so saving it again works them out.
    const again = items.every((i) => i.foodId && i.source !== 'guess')
    return (
      <View style={styles.gap}>
        <AppText size="xs" weight="semibold" color="inkDim">Nutrients weren't tracked for this meal</AppText>
        <Card style={styles.note}>
          <Icon name="info" size={16} color="inkDim" />
          <AppText size="xs" color="inkDim" style={styles.flex}>
            {again ? 'Meals saved before nutrients were added have calories only. Save this meal again to work its nutrients out.' : 'Some items here have no nutrient figures.'}
          </AppText>
        </Card>
      </View>
    )
  }
  if (!meal) return null

  const line = mealLine(meal.nutrients, masked)
  const notTracked = untrackedLine(meal.items)
  const lone = meal.items.filter((i) => i.nutrients?.untracked)
  const reason = lone.length === 1 ? untrackedReason(lone[0]) : null
  return (
    <View style={styles.gap}>
      <AppText size="sm" weight="semibold" accessibilityLabel={masked && line ? 'Nutrients, hidden' : undefined}>{line ?? noFiguresLine(meal.items.length)}</AppText>
      {!!notTracked && <AppText size="xs" weight="semibold" color="primary">{notTracked}</AppText>}
      {line && (
        <PressableScale onPress={() => setOpen(true)} scaleTo={0.95} style={styles.link} accessibilityRole="button" accessibilityLabel={`All nutrients in this ${slot.toLowerCase()}`}>
          <AppText size="sm" weight="bold" color="primary">All nutrients</AppText>
          <Icon name="chevronRight" size={16} color="primary" />
        </PressableScale>
      )}
      {!!reason && (
        <Card style={styles.note}>
          <Icon name="info" size={16} color="inkDim" />
          <AppText size="xs" color="inkDim" style={styles.flex}>{reason}</AppText>
        </Card>
      )}
      <NutrientsSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={`${slot} · nutrients`}
        subtitle={saved ? 'Estimate · USDA and Snack n Sweat recipes' : 'Estimate, worked out on this phone. The saved figures come from the server when you save.'}
        meal={meal}
        masked={masked}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  gap: { gap: spacing.xs, paddingHorizontal: spacing.xs },
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2, paddingVertical: 4 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 12, marginTop: spacing.xs },
  flex: { flex: 1 },
})
