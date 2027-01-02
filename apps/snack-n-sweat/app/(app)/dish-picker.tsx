import { useEffect, useMemo, useState } from 'react'
import { Keyboard, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import ItemEditSheet from '@/components/food/ItemEditSheet'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import PressableScale from '@/components/ui/PressableScale'
import type { Food } from '@snack-n-sweat/types'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { portionLine, SOURCE_TAG, type DraftItem } from '@/lib/food/items'
import { pickedFor, searchDishes, usePick } from '@/lib/food/pick'
import { useFoodTable } from '@/lib/tables'
import { colors, spacing } from '@/theme'

// Pick a dish (design 2.5, mockup 04): search the food table on the phone, pick, set quantity
// and unit, add. Search words never leave the phone.
export default function DishPicker() {
  usePrivacyMask()
  const { value: index, load, error: tableError } = useFoodTable()
  // Opened for a row, it searches the row's name and offers each dish at the row's weight.
  const row = usePick((p) => p.row)
  const [query, setQuery] = useState(() => usePick.getState().row?.name ?? '')
  const [chosen, setChosen] = useState<DraftItem | null>(null)
  useEffect(() => {
    void load()
  }, [])

  const { foods: results, byWord } = useMemo(() => (index && query.trim() ? searchDishes(query, index) : { foods: [], byWord: false }), [index, query])
  const usual = (food: Food): DraftItem => pickedFor(food, row, index!)

  const add = (item: DraftItem) => {
    usePick.getState().deliver(item)
    setChosen(null)
    router.back()
  }

  return (
    // Its own sheet host: iOS draws this modal over the root, where the app's sheets would sit under it.
    <BottomSheetModalProvider>
      <ScreenScaffold title="Pick a dish" back="close" peek={false}>
        <View style={styles.search}>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="Search dishes, like chawal or poha"
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel="Search dishes"
            leftSlot={<Icon name="search" size={20} color="inkDim" />}
            rightSlot={
              query ? (
                <PressableScale onPress={() => setQuery('')} scaleTo={0.88} hitSlop={10} accessibilityLabel="Clear search">
                  <Icon name="close" size={18} color="inkDim" />
                </PressableScale>
              ) : null
            }
          />
          {index && (
            <AppText size="xs" color="inkDim">
              {query.trim() && results.length === 0
                ? 'Not in the list. Try another name for it.'
                : byWord
                  ? 'Nothing for the whole name, so these match its words.'
                  : 'Searches the food list on this phone, so it works offline.'}
            </AppText>
          )}
        </View>
        {!index && <AppText size="sm" color="danger">{tableError ?? 'Loading the food list...'}</AppText>}
        {results.length > 0 && (
          <Card padded={false}>
            {results.map((food, i) => {
              const row = usual(food)
              const tag = SOURCE_TAG[food.source]
              return (
                <PressableScale
                  key={food.id}
                  onPress={() => {
                    // Else the Add sheet opens under the search keyboard, its button hidden.
                    Keyboard.dismiss()
                    setChosen(row)
                  }}
                  scaleTo={0.985}
                  accessibilityLabel={`${food.name}, ${portionLine(row)}, ${formatHealth(row.kcal, 'kcal')}${tag ? `, ${tag}` : ''}`}
                  style={[styles.row, i > 0 && styles.divider]}
                >
                  <Icon name="meal" size={17} containerSize={34} containerRadius={11} container="square" gradient="amber" />
                  <View style={styles.flex}>
                    <AppText size="sm" weight="bold" numberOfLines={1}>{food.name[0].toUpperCase() + food.name.slice(1)}</AppText>
                    <AppText size="xs" color="inkDim" numberOfLines={1}>{tag ? `${tag} · ` : ''}{portionLine(row)}</AppText>
                  </View>
                  <AppText size="sm" weight="black">{formatHealth(row.kcal, 'kcal')}</AppText>
                </PressableScale>
              )
            })}
          </Card>
        )}
      </ScreenScaffold>
      <ItemEditSheet item={chosen} index={index} adding onClose={() => setChosen(null)} onRemove={() => setChosen(null)} onDone={add} />
    </BottomSheetModalProvider>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  search: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, paddingHorizontal: 16 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
})
