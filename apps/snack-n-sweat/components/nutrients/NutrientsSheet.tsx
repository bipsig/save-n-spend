import { useEffect, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import type { MealItem, MealNutrients, NutrientKey } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import NutrientRow from '@/components/nutrients/NutrientRow'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import SectionHeader from '@/components/ui/SectionHeader'
import { nutrientSpoken, nutrientText } from '@/lib/format/health'
import { portionLine, SOURCE_TAG } from '@/lib/food/items'
import { NUTRIENT, SECTIONS } from '@/lib/nutrients/list'
import { figureOf, figureText, itemsFor, mealMissLine, stacks, UNTRACKED_TAG } from '@/lib/nutrients/view'
import { spacing } from '@/theme'

type Props = {
  visible: boolean
  onClose: () => void
  /** "Lunch · nutrients". */
  title: string
  /** "Estimate · USDA and our recipes", or the preview's line. */
  subtitle: string
  meal: { items: MealItem[]; nutrients: MealNutrients }
  masked: boolean
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

// A meal's All nutrients sheet (design 9.2, mockup meal.html): Main, vitamins and minerals, then
// the rest, each the meal's figure; a tap shows the items that gave it. Items with no nutrients
// are listed at the bottom with their reason. Facts only.
export default function NutrientsSheet({ visible, onClose, title, subtitle, meal, masked }: Props) {
  const sheet = usePresented(visible)
  const stacked = stacks(useWindowDimensions().fontScale)
  const [open, setOpen] = useState<NutrientKey | null>(null)
  useEffect(() => {
    if (visible) setOpen(null)
  }, [visible])
  const untracked = meal.items.filter((i) => i.nutrients?.untracked)

  return (
    <AppSheet ref={sheet} onDismiss={onClose} scrollable scrollResetKey={open ?? 'all'} footer={<SheetFooter><Button label="Done" onPress={onClose} /></SheetFooter>}>
      {open === null ? (
        <>
          <AppText size="lg" weight="black" accessibilityRole="header">{title}</AppText>
          <AppText size="xs" color="inkDim">{subtitle}</AppText>
          {SECTIONS.map((section) => (
            <View key={section.title} style={styles.section}>
              <SectionHeader label={section.title} />
              <Card padded={false}>
                {section.keys.map((key, i) => {
                  const f = figureOf(meal.nutrients.n, meal.nutrients.miss, key)
                  const sub = f.state === 'none' ? null : mealMissLine(meal.items, key)
                  const spoken = f.state === 'none' ? 'not tracked' : nutrientSpoken(f.value, NUTRIENT[key], masked, f.state === 'atLeast')
                  return (
                    <NutrientRow
                      key={key}
                      first={i === 0}
                      name={NUTRIENT[key].name}
                      value={figureText(f, key, masked)}
                      sub={sub}
                      stacked={stacked}
                      accessibilityLabel={[NUTRIENT[key].name, spoken, sub].filter(Boolean).join(', ')}
                      onPress={f.state === 'none' ? undefined : () => setOpen(key)}
                    />
                  )
                })}
              </Card>
            </View>
          ))}
          {untracked.length > 0 && (
            <View style={styles.section}>
              <SectionHeader label="Not tracked" />
              <Card padded={false}>
                {untracked.map((item, i) => (
                  <NutrientRow
                    key={`${item.name}:${i}`}
                    first={i === 0}
                    name={capital(item.name)}
                    value=""
                    sub={UNTRACKED_TAG[item.nutrients?.untracked ?? 'noFigures']}
                    stacked={stacked}
                    accessibilityLabel={`${item.name}, ${UNTRACKED_TAG[item.nutrients?.untracked ?? 'noFigures']}`}
                  />
                ))}
              </Card>
            </View>
          )}
        </>
      ) : (
        <ItemsFor nutrient={open} meal={meal} masked={masked} stacked={stacked} title={title} onBack={() => setOpen(null)} />
      )}
    </AppSheet>
  )
}

function ItemsFor({ nutrient, meal, masked, stacked, title, onBack }: { nutrient: NutrientKey; meal: Props['meal']; masked: boolean; stacked: boolean; title: string; onBack: () => void }) {
  const info = NUTRIENT[nutrient]
  const f = figureOf(meal.nutrients.n, meal.nutrients.miss, nutrient)
  const { gave, without } = itemsFor(meal.items, nutrient)
  const untracked = meal.items.filter((i) => i.nutrients?.untracked).length
  const slot = title.split(' · ')[0].toLowerCase()
  return (
    <>
      <PressableScale onPress={onBack} scaleTo={0.95} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to all nutrients">
        <Icon name="chevronLeft" size={22} color="ink" />
        <AppText size="lg" weight="black" accessibilityRole="header" style={styles.flex}>{info.name} in {slot}</AppText>
      </PressableScale>
      <AppText size="xs" color="inkDim">{figureText(f, nutrient, masked)} · estimate</AppText>
      <Card padded={false}>
        {gave.map(({ item, value }, i) => {
          const tag = SOURCE_TAG[item.source]
          return (
            <NutrientRow
              key={`${item.name}:${i}`}
              first={i === 0}
              name={capital(item.name)}
              value={nutrientText(value, info, masked)}
              sub={[portionLine(item), tag].filter(Boolean).join(' · ')}
              stacked={stacked}
              accessibilityLabel={`${item.name}, ${nutrientSpoken(value, info, masked)}`}
            />
          )
        })}
        {without.map((item, i) => (
          <NutrientRow key={`w:${item.name}:${i}`} first={gave.length === 0 && i === 0} name={capital(item.name)} value="Not known" sub={portionLine(item)} stacked={stacked} accessibilityLabel={`${item.name}, not known`} />
        ))}
      </Card>
      <AppText size="xs" color="inkDim">
        {without.length === 0 && untracked === 0
          ? `Every item in this meal has a ${info.name.toLowerCase()} figure.`
          : `${info.name} reads at least this much: some items here have no ${info.name.toLowerCase()} figure.`}
      </AppText>
    </>
  )
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  flex: { flex: 1 },
})
