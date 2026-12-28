import { useEffect, useMemo, useState } from 'react'
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { router } from 'expo-router'
import ItemEditSheet from '@/components/food/ItemEditSheet'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import { searchFoods } from '@/lib/api/data/findFood'
import type { Food } from '@snack-n-sweat/types'
import { formatHealth, usePrivacyMask } from '@/lib/format/health'
import { defaultUnit, itemForFood, portionLine, shortName, SOURCE_TAG, type DraftItem } from '@/lib/food/items'
import { usePick } from '@/lib/food/pick'
import { useFoodTable } from '@/lib/tables'
import { radius, slotGradients, spacing, useColors } from '@/theme'

// Pick a dish (design 2.5, mockup 04): search the food table on the phone, pick, set quantity
// and unit, add. Search words never leave the phone.
export default function DishPicker() {
  const c = useColors()
  usePrivacyMask()
  const { value: index, load, error: tableError } = useFoodTable()
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<DraftItem | null>(null)
  useEffect(() => {
    void load()
  }, [])

  const results = useMemo(() => (index && query.trim() ? searchFoods(query, index) : []), [index, query])
  const usual = (food: Food): DraftItem => itemForFood(food, shortName(food), 1, defaultUnit(food), index?.table.portions ?? {})

  const add = (item: DraftItem) => {
    usePick.getState().deliver(item)
    setChosen(null)
    router.back()
  }

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" style={[styles.round, { backgroundColor: c.surface2 }]}>
          <Icon name="close" size={22} />
        </Pressable>
        <AppText size="lg" weight="black" accessibilityRole="header">Pick a dish</AppText>
      </View>
      <View style={[styles.search, { backgroundColor: c.card, borderColor: c.primary }]}>
        <Icon name="search" size={20} color="inkDim" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search dishes, like chawal or poha"
          placeholderTextColor={c.gray500}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel="Search dishes"
          style={[styles.flex, styles.input, { color: c.ink }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
            <Icon name="close" size={18} color="inkDim" />
          </Pressable>
        ) : null}
      </View>
      {!index && <AppText size="sm" color="danger" style={styles.pad}>{tableError ?? 'Loading the food list...'}</AppText>}
      <FlatList
        data={results}
        keyExtractor={(f) => f.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          index ? (
            <AppText size="sm" color="gray700" style={styles.pad}>
              {query.trim() ? 'Not in the list. Try another name for it.' : 'Searches the food list on this phone, so it works offline.'}
            </AppText>
          ) : null
        }
        renderItem={({ item: food }) => {
          const row = usual(food)
          const tag = SOURCE_TAG[food.source]
          return (
            <Pressable
              onPress={() => setChosen(row)}
              accessibilityRole="button"
              accessibilityLabel={`${food.name}, ${portionLine(row)}, ${formatHealth(row.kcal, 'kcal')}${tag ? `, ${tag}` : ''}`}
              style={({ pressed }) => [styles.row, { backgroundColor: c.card, borderColor: c.line }, pressed && { opacity: 0.7 }]}
            >
              <LinearGradient colors={[...slotGradients.breakfast]} style={styles.chip}>
                <Icon name="meal" size={16} color="onBrand" />
              </LinearGradient>
              <View style={styles.flex}>
                <AppText size="sm" weight="bold" numberOfLines={1}>
                  {food.name[0].toUpperCase() + food.name.slice(1)}
                  {tag ? <AppText size="xs" weight="bold" color="primary">  {tag.toUpperCase()}</AppText> : null}
                </AppText>
                <AppText size="xs" color="gray700">{portionLine(row)}</AppText>
              </View>
              <AppText size="sm" weight="black">{formatHealth(row.kcal, 'kcal')}</AppText>
            </Pressable>
          )
        }}
      />
      <ItemEditSheet item={chosen} index={index} adding onClose={() => setChosen(null)} onRemove={() => setChosen(null)} onDone={add} />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, minHeight: 52 },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.xl, marginTop: spacing.sm, borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: spacing.md },
  input: { fontSize: 17, fontWeight: '600', paddingVertical: spacing.md },
  pad: { padding: spacing.xl },
  list: { padding: spacing.xl, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  chip: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
