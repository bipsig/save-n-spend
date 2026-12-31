import { useState } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import type { ExerciseStat } from '@snack-n-sweat/types'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import { stacks } from '@/lib/nutrients/view'
import { bestSetText, exerciseList, listRowSpoken, listSub, SEARCH_FROM } from '@/lib/progress/exercises'
import { colors, spacing } from '@/theme'

type Props = {
  stats: ExerciseStat[] | undefined
  loading: boolean
  error: string | null
  onRetry: () => void
  masked: boolean
  /** The account's today, for the year on a day outside it. */
  today: string
  onOpen: (key: string) => void
}

// Progress → Exercises (SNW-120 10.1, mockup history-options.html): every exercise you've logged,
// newest first, with its best set; a search over 12. Names, days and session counts stay in
// privacy mode; the best set masks. At the largest sizes the best set moves under the name.
export default function ExercisesView({ stats, loading, error, onRetry, masked, today, onOpen }: Props) {
  const [query, setQuery] = useState('')
  const stacked = stacks(useWindowDimensions().fontScale)
  if (!stats) {
    if (error) {
      return (
        <>
          <AppText size="sm" weight="bold" color="danger">{error}</AppText>
          <Button label="Try again" variant="secondary" size="sm" onPress={onRetry} />
        </>
      )
    }
    return loading ? <AppText size="sm" color="inkDim">Loading exercises...</AppText> : null
  }
  const rows = exerciseList(stats, query)
  return (
    <>
      {stats.length > SEARCH_FROM && (
        <Input
          value={query}
          onChangeText={setQuery}
          placeholder="Search your exercises"
          accessibilityLabel="Search your exercises"
          autoCorrect={false}
          returnKeyType="search"
          leftSlot={<Icon name="search" size={18} color="inkDim" />}
        />
      )}
      {rows.length === 0
        ? <AppText size="sm" color="inkDim">None of your exercises is called that.</AppText>
        : (
            <Card padded={false}>
              {rows.map((s, i) => (
                <Pressable
                  key={s.key}
                  onPress={() => onOpen(s.key)}
                  style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={listRowSpoken(s, masked, today)}
                >
                  <View style={[styles.line, stacked && styles.stacked]}>
                    <View style={!stacked && styles.grow}>
                      <AppText size="sm" weight="bold">{s.name}</AppText>
                      <AppText size="xs" color="inkDim">{listSub(s, today)}</AppText>
                    </View>
                    <View style={!stacked && styles.best}>
                      <AppText size="xs" color="inkDim" maxFontSizeMultiplier={2}>Best</AppText>
                      <AppText size="sm" weight="black">{bestSetText(s.measure, s.best, masked)}</AppText>
                    </View>
                  </View>
                  <Icon name="chevronRight" size={18} color="inkDim" />
                </Pressable>
              ))}
            </Card>
          )}
    </>
  )
}

const styles = StyleSheet.create({
  line: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  grow: { flex: 1 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 },
  best: { alignItems: 'flex-end' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  pressed: { opacity: 0.7 },
})
