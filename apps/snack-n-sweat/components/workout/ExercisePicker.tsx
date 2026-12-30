import { useEffect, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import PressableScale from '@/components/ui/PressableScale'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Toggle from '@/components/ui/Toggle'
import type { ExerciseMeasure, ExerciseStat, ExerciseTable, LibraryExercise, MyExercise } from '@snack-n-sweat/types'
import { haptics } from '@/lib/haptics'
import {
  EXERCISE_CAPS, GROUPS, measureLine, newOwnKey, ownNameProblem, recentRows, searchExercises, shortDay, type PickRow,
} from '@/lib/workout/exercises'
import { colors, spacing } from '@/theme'

type Props = {
  open: boolean
  library: ExerciseTable | null
  mine: MyExercise[]
  stats: ExerciseStat[]
  /** Keys already in the workout: shown, not pickable. */
  taken: Set<string>
  /** Own exercises this workout makes, not on the server yet: their names are taken too. */
  pendingOwn: Pick<MyExercise, 'name'>[]
  /** How many more the workout can take (20 in all). */
  room: number
  onAdd: (rows: (PickRow & { isNew?: boolean })[]) => void
  onClose: () => void
}

// "Weight" fits an SE's segment; VoiceOver hears the whole name.
const COUNT_OPTIONS: { key: ExerciseMeasure; label: string; accessibilityLabel: string }[] = [
  { key: 'reps', label: 'Reps', accessibilityLabel: 'Reps' },
  { key: 'weight', label: 'Weight', accessibilityLabel: 'Reps and weight' },
  { key: 'time', label: 'Time', accessibilityLabel: 'Time' },
]

// Add exercise (SNW-120 7.3, mockup picker-routines): search by name or alias, Recent, your own,
// then the list by group. Tick several, then Add. A search that finds nothing offers to make your
// own, which works offline: it's made on the server with the workout.
export default function ExercisePicker({ open, library, mine, stats, taken, pendingOwn, room, onAdd, onClose }: Props) {
  const ref = usePresented(open)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<LibraryExercise['group'] | 'all'>('all')
  const [picked, setPicked] = useState<PickRow[]>([])
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [measure, setMeasure] = useState<ExerciseMeasure>('reps')
  const [equipment, setEquipment] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setGroup('all')
    setPicked([])
    setCreating(false)
    setError(null)
  }, [open])

  const lookup = { library, mine }
  const recent = useMemo(() => recentRows(stats, lookup), [stats, library, mine])
  const recentKeys = new Set(recent.map((r) => r.key))
  const matches = useMemo(() => searchExercises(query, library, mine), [query, library, mine])
  // Create only for a name that could be made: not a list name or alias, nor one of yours.
  const canCreate = !ownNameProblem(query, library, [...mine, ...pendingOwn])
  const listRows: PickRow[] = (library?.exercises ?? [])
    .filter((e) => (group === 'all' || e.group === group) && !recentKeys.has(e.key))
    .map((e) => ({ key: e.key, name: e.name, measure: e.measure, bodyweight: e.bodyweight, each: e.each, perSide: e.perSide, group: e.group }))
  const ownRows: PickRow[] = mine.filter((m) => !recentKeys.has(m.key)).map((m) => ({ key: m.key, name: m.name, measure: m.measure, bodyweight: m.bodyweight, own: true }))
  const pickedKeys = new Set(picked.map((p) => p.key))
  const full = picked.length >= room

  const toggle = (row: PickRow) => {
    haptics.select()
    setPicked((p) => (p.some((x) => x.key === row.key) ? p.filter((x) => x.key !== row.key) : p.length >= room ? p : [...p, row]))
  }

  const startCreate = () => {
    setName(query.trim().slice(0, EXERCISE_CAPS.myExerciseName))
    setMeasure('reps')
    setEquipment(false)
    setError(null)
    setCreating(true)
  }

  const create = () => {
    const problem = ownNameProblem(name, library, [...mine, ...pendingOwn])
    if (problem) {
      setError(problem)
      return
    }
    if (picked.length >= room) {
      setError(`A workout can have up to ${EXERCISE_CAPS.exercisesPerWorkout} exercises`)
      return
    }
    haptics.select()
    onAdd([...picked, { key: newOwnKey(), name: name.trim(), measure, bodyweight: measure === 'weight' ? false : !equipment, own: true, isNew: true }])
  }

  const row = (r: PickRow, i: number) => {
    const inWorkout = taken.has(r.key)
    const on = pickedKeys.has(r.key)
    const sub = [measureLine(r), r.lastDay ? `last ${shortDay(r.lastDay)}` : null, r.alias ? `also “${r.alias}”` : null, inWorkout ? 'in this workout' : null].filter(Boolean).join(' · ')
    return (
      <PressableScale
        key={r.key}
        onPress={() => toggle(r)}
        disabled={inWorkout || (full && !on)}
        scaleTo={0.985}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on || inWorkout, disabled: inWorkout || (full && !on) }}
        accessibilityLabel={`${r.name}, ${sub}`}
        style={[styles.row, i > 0 && styles.divider, (inWorkout || (full && !on)) && styles.dim]}
      >
        <Icon name={on || inWorkout ? 'checkCircle' : 'circle'} size={24} color={on ? 'brandDeep' : 'gray500'} />
        <View style={styles.flex}>
          <AppText size="sm" weight="bold">{r.name}</AppText>
          <AppText size="xs" color="inkDim">{sub}</AppText>
        </View>
      </PressableScale>
    )
  }

  const section = (label: string, rows: PickRow[]) =>
    rows.length ? (
      <View style={styles.section} key={label}>
        <Caps header>{label}</Caps>
        <Card padded={false}>{rows.map(row)}</Card>
      </View>
    ) : null

  const nameProblem = creating && name.trim() ? ownNameProblem(name, library, [...mine, ...pendingOwn]) : null

  return (
    <AppSheet
      ref={ref}
      onDismiss={onClose}
      scrollable
      snapPoints={['92%']}
      scrollResetKey={creating ? 'create' : `pick-${group}`}
      footer={
        <SheetFooter error={creating ? error : null}>
          {creating ? (
            <>
              <Button label={name.trim() ? `Add ${name.trim()}` : 'Add exercise'} onPress={create} disabled={!name.trim() || !!nameProblem} />
              <Button label="Back to the list" variant="ghost" size="sm" onPress={() => setCreating(false)} />
            </>
          ) : (
            <Button
              label={picked.length ? `Add ${picked.length} ${picked.length === 1 ? 'exercise' : 'exercises'}` : 'Tick the exercises to add'}
              onPress={() => onAdd(picked)}
              disabled={!picked.length}
            />
          )}
        </SheetFooter>
      }
    >
      {creating ? (
        <>
          <AppText size="lg" weight="black" accessibilityRole="header">Your own exercise</AppText>
          <AppText size="sm" color="inkDim">Not in the list? Add it once; it's yours from then on.</AppText>
          <Input
            label="Name"
            value={name}
            onChangeText={(t) => { setError(null); setName(t.slice(0, EXERCISE_CAPS.myExerciseName)) }}
            maxLength={EXERCISE_CAPS.myExerciseName}
            placeholder="Archer push-up"
            error={nameProblem ?? undefined}
            InputComponent={BottomSheetTextInput}
          />
          <View style={styles.section}>
            <Caps>How do you count it?</Caps>
            <SegmentedControl segments={COUNT_OPTIONS} value={measure} onChange={setMeasure} accessibilityLabel="How do you count it?" />
          </View>
          {measure !== 'weight' && (
            <Card style={styles.toggleRow}>
              <View style={styles.flex}>
                <AppText size="sm" weight="bold">Uses equipment</AppText>
                <AppText size="xs" color="inkDim">Off means your body is the weight, like push-ups.</AppText>
              </View>
              <Toggle value={equipment} onValueChange={setEquipment} label="Uses equipment" />
            </Card>
          )}
          <AppText size="xs" color="inkDim">The way it's counted can't change later. You can rename it.</AppText>
        </>
      ) : (
        <>
          {/* Capped so "exercises" stays one word on an SE at the largest text. */}
          <AppText size="lg" weight="black" accessibilityRole="header" maxFontSizeMultiplier={2}>Add exercises</AppText>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="Search, like push-ups or dand"
            accessibilityLabel="Search exercises"
            autoCorrect={false}
            leftSlot={<Icon name="search" size={18} color="inkDim" />}
            InputComponent={BottomSheetTextInput}
          />
          {!library && <AppText size="sm" color="inkDim">The exercise list needs one download first. Connect, or make your own below.</AppText>}
          {full && <AppText size="xs" color="inkDim">{`A workout can have up to ${EXERCISE_CAPS.exercisesPerWorkout} exercises`}</AppText>}
          {query.trim() ? (
            <>
              {section('Matches', matches)}
              {canCreate && (
                <PressableScale onPress={startCreate} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`Create your own: ${query.trim()}`} style={styles.create}>
                  <Icon name="add" size={18} color="primary" />
                  <AppText size="sm" weight="bold" color="primary" style={styles.flex}>Create “{query.trim()}”</AppText>
                </PressableScale>
              )}
            </>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
                {[{ group: 'all' as const, label: 'All' }, ...GROUPS].map((g) => (
                  <Chip key={g.group} label={g.label} size="sm" selected={group === g.group} onPress={() => setGroup(g.group)} />
                ))}
              </ScrollView>
              {group === 'all' && section('Recent', recent)}
              {group === 'all' && section('Your exercises', ownRows)}
              {section('From the list', listRows)}
              <PressableScale onPress={startCreate} scaleTo={0.985} accessibilityRole="button" accessibilityLabel="Create your own exercise" style={styles.create}>
                <Icon name="add" size={18} color="primary" />
                <AppText size="sm" weight="bold" color="primary" style={styles.flex}>Not in the list? Create your own</AppText>
              </PressableScale>
            </>
          )}
        </>
      )}
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: spacing.sm },
  chips: { gap: spacing.xs, paddingRight: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 10, paddingHorizontal: 16, minHeight: 56 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  dim: { opacity: 0.5 },
  create: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.xs },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
})
