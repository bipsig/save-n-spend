import { StyleSheet, TextInput, View } from 'react-native'
import Card from '@/components/data/Card'
import { AppText } from '@/components/ui/AppText'
import Badge from '@/components/ui/Badge'
import Caps from '@/components/ui/Caps'
import Icon from '@/components/ui/Icon'
import IconButton from '@/components/ui/IconButton'
import PressableScale from '@/components/ui/PressableScale'
import { haptics } from '@/lib/haptics'
import { clockText } from '@/lib/format/health'
import {
  cardHeading, FIELD_WORD, fieldLabel, fieldsOf, measureLine, parseClock, withSetAdded, type DraftExercise, type DraftSet, type SetField as Field,
} from '@/lib/workout/exercises'
import { colors, spacing } from '@/theme'
import SetField from './SetField'

/** What a field needs from the screen to walk the keyboard bar. */
export type FieldNav = { register: (input: TextInput | null) => void; onPrev?: () => void; onNext?: () => void }

type Props = {
  exercise: DraftExercise
  /** The Last time line, already masked in privacy mode; null for one never done. */
  lastLine: string | null
  /** Hidden in privacy mode by the screen. */
  bestYet: boolean
  /** Largest text: "Set 2" on its own line, the fields side by side under it. */
  stacked: boolean
  onSets: (sets: DraftSet[]) => void
  onMenu: () => void
  nav: (setIndex: number, field: Field) => FieldNav
}

const HEAD: Record<Field, (each: boolean) => string> = {
  kg: (each) => (each ? 'kg each' : 'kg'),
  reps: () => 'Reps',
  time: () => 'Time',
  added: () => '+kg',
}

// One exercise on the workout entry (SNW-120 7.2, mockup set-rows A): its name, how it's counted,
// last time's sets, then a small table of sets. Reordering is in the ⋯ menu, so it works with
// VoiceOver and Switch Control; nothing is dragged.
export default function ExerciseCard({ exercise: e, lastLine, bestYet, stacked, onSets, onMenu, nav }: Props) {
  const fields = fieldsOf(e)
  const each = !!e.each
  const change = (i: number, field: Field, text: string) => onSets(e.sets.map((s, j) => (j === i ? { ...s, [field]: text } : s)))
  // A time typed as seconds or m:ss reads back as m:ss once the field is left.
  const tidyTime = (i: number) => {
    const t = parseClock(e.sets[i]?.time ?? '')
    if (t !== null && t > 0) change(i, 'time', clockText(t))
  }
  const n = e.sets.length

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={styles.flex} accessible accessibilityRole="header" accessibilityLabel={`${cardHeading(e)}${bestYet ? ', best yet' : ''}`}>
          <View style={styles.nameRow}>
            <AppText size="md" weight="black">{e.name}</AppText>
            {bestYet && <Badge label="Best yet" tone="success" size="sm" />}
          </View>
          <AppText size="xs" color="inkDim">{measureLine(e)}</AppText>
        </View>
        <IconButton icon="more" size={36} onPress={onMenu} accessibilityRole="button" accessibilityLabel={`More for ${e.name}`} accessibilityHint="Move, added weight or remove" />
      </View>
      {lastLine && <AppText size="xs" color="inkDim">{lastLine}</AppText>}

      {n > 0 && !stacked && (
        <View style={styles.row} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Caps size="sm" style={styles.setCol}>Set</Caps>
          {fields.map((f) => <Caps key={f} size="sm" style={styles.headCell}>{HEAD[f](each)}</Caps>)}
          <View style={styles.remove} />
        </View>
      )}
      {e.sets.map((s, i) => (
        <View key={i} style={stacked ? styles.stack : styles.row}>
          <AppText size={stacked ? 'md' : 'sm'} weight="bold" color={stacked ? 'ink' : 'inkDim'} style={!stacked && styles.setCol} accessibilityElementsHidden importantForAccessibility="no">
            {stacked ? `Set ${i + 1}` : i + 1}
          </AppText>
          <View style={styles.cells}>
            {fields.map((f) => {
              const go = nav(i, f)
              return (
                <View key={f} style={styles.field}>
                  {stacked && <Caps size="sm" style={styles.stackHead}>{HEAD[f](each)}</Caps>}
                  <SetField
                    ref={go.register}
                    id={`${e.key}-${i}-${f}`}
                    field={f}
                    value={s[f]}
                    onChangeText={(t) => change(i, f, t)}
                    onBlur={f === 'time' ? () => tidyTime(i) : undefined}
                    label={fieldLabel(i + 1, f, each)}
                    barLabel={`Set ${i + 1} · ${FIELD_WORD[f]}`}
                    onPrev={go.onPrev}
                    onNext={go.onNext}
                  />
                </View>
              )
            })}
            <PressableScale
              onPress={() => {
                haptics.tap()
                onSets(e.sets.filter((_, j) => j !== i))
              }}
              scaleTo={0.9}
              accessibilityRole="button"
              accessibilityLabel={`Remove set ${i + 1}`}
              style={styles.remove}
            >
              <Icon name="close" size={16} color="inkDim" />
            </PressableScale>
          </View>
        </View>
      ))}
      <PressableScale
        onPress={() => {
          haptics.select()
          onSets(withSetAdded(e.sets))
        }}
        scaleTo={0.98}
        accessibilityRole="button"
        accessibilityLabel={n ? `Add set ${n + 1}, copies set ${n}` : 'Add set 1'}
        style={styles.addSet}
      >
        <Icon name="add" size={16} color="primary" />
        <AppText size="sm" weight="bold" color="primary">Add set</AppText>
      </PressableScale>
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  flex: { flex: 1 },
  // A heading that wraps at the largest text ("kg each") keeps the fields of a set level.
  field: { flex: 1, justifyContent: 'flex-end' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stack: { gap: spacing.xs, paddingTop: spacing.xs },
  cells: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  setCol: { width: 28, textAlign: 'center' },
  headCell: { flex: 1, minWidth: 64, textAlign: 'center' },
  stackHead: { marginBottom: 2 },
  remove: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  addSet: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, minHeight: 44,
    borderWidth: 1, borderStyle: 'dashed', borderColor: colors.fieldBorder, borderRadius: 14,
  },
})
