import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import AppSheet from '@/components/sheets/AppSheet'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Caps from '@/components/ui/Caps'
import Chip from '@/components/ui/Chip'
import FormError from '@/components/ui/FormError'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import OptionTile from '@/components/ui/OptionTile'
import PressableScale from '@/components/ui/PressableScale'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Toggle from '@/components/ui/Toggle'
import ExerciseCard, { type FieldNav } from '@/components/workout/ExerciseCard'
import ExercisePicker from '@/components/workout/ExercisePicker'
import { post, request } from '@/lib/api/client'
import { messageOf } from '@/lib/api/error'
import type {
  DayReply, Effort, ExerciseStat, LatestWorkoutReply, ListReply, MyExercise, Page, Routine, RoutineReply, Sport, Workout, WorkoutBody, WorkoutKind, WorkoutPatchBody, WorkoutReply,
} from '@snack-n-sweat/types'
import { deleteWorkout, routineKey } from '@/lib/deletes'
import { takeEditingWorkout } from '@/lib/workout/editing'
import { todayIn } from '@/lib/days'
import { usePrivacyMask } from '@/lib/format/health'
import { haptics } from '@/lib/haptics'
import { makeIdempotencyKey, sendKeyed } from '@/lib/idempotency'
import { weekShown, withQueuedOwn } from '@/lib/pendingDay'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { useActivityTable, useExerciseTable } from '@/lib/tables'
import { burnedPreview, effortDoesNotChange, KINDS, MINUTE_CHIPS, SPORTS, variantFor } from '@/lib/workout/burned'
import { carryOnLines, clearDraft, DRAFT_WRITE_MS, readDraft, writeDraft, type WorkoutDraft } from '@/lib/workout/draft'
import {
  EXERCISE_CAPS, exerciseBody, exercisesProblem, fieldsOf, fromRoutine, fromSaved, isBestYet, lastTimeLine, prefilled, type DraftExercise, type PickRow, type SetField,
} from '@/lib/workout/exercises'
import { KIND_LOOK } from '@/lib/workout/kindLook'
import { defaultRoutineName, EXERCISE_KINDS, filledLine, fillPrint, repeatLabel, routineBody, showsExercises, type FillShape } from '@/lib/workout/routines'
import { useConnectivity } from '@/store/connectivity'
import { QUEUED_MESSAGE, useOutbox, writeOrQueue } from '@/store/outbox'
import { usePendingDeletes } from '@/store/pendingDeletes'
import { useSession } from '@/store/session'
import { toast } from '@/store/toast'
import { spacing } from '@/theme'

// Add a workout (design 2.6, mockup 05), and its exercises (SNW-120 7, mockups entry-options A
// and set-rows A). The burned estimate is shown beside the food figure, never taken off it (D7);
// with no weight there is no estimate, and the workout saves anyway. A workout with no exercises
// is sent exactly as before.
export default function WorkoutEntry() {
  const masked = usePrivacyMask()
  const timeZone = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const offline = useConnectivity((s) => s.offline)
  const { value: table, load } = useActivityTable()
  const { value: library, load: loadLibrary } = useExerciseTable()
  const { data: day } = useApiQuery<DayReply>('/day')
  const stacked = useWindowDimensions().fontScale >= 1.5
  // Editing a logged workout (from Today) or adding one (SNW-27).
  const [editing] = useState(takeEditingWorkout)
  const [kind, setKind] = useState<WorkoutKind>(editing?.kind ?? 'walk')
  const [sport, setSport] = useState<Sport | null>(editing?.sport ?? null)
  const [minutes, setMinutes] = useState(editing?.minutes ?? 30)
  const [custom, setCustom] = useState(!!editing && !MINUTE_CHIPS.includes(editing.minutes))
  const [effort, setEffort] = useState<Effort>(editing?.effort ?? 'moderate')
  const [exercises, setExercises] = useState<DraftExercise[]>(() => (editing ? fromSaved(editing.exercises ?? [], { library: useExerciseTable.getState().value, mine: [] }) : []))
  const [savedList] = useState(() => JSON.stringify(exercises.map(exerciseBody)))
  const [routineId, setRoutineId] = useState<string | undefined>(undefined)
  const [clientId, setClientId] = useState(makeIdempotencyKey)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [alsoRoutine, setAlsoRoutine] = useState(false)
  const [routineName, setRoutineName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [menuFor, setMenuFor] = useState<number | null>(null)
  const [filled, setFilled] = useState<{ line: string; before: FillShape; after: string } | null>(null)
  // A draft left from earlier, offered until Carry on or Start fresh; nothing is written meanwhile.
  const [carry, setCarry] = useState<WorkoutDraft | null>(null)
  const [draftRead, setDraftRead] = useState(!!editing)

  const { data: statsReply } = useApiQuery<ListReply<ExerciseStat>>('/exercises/stats')
  const { data: mineReply } = useApiQuery<ListReply<MyExercise>>('/my-exercises')
  const { data: routinesReply } = useApiQuery<ListReply<Routine>>(editing ? null : '/routines')
  const { data: latestReply } = useApiQuery<LatestWorkoutReply>(!editing && EXERCISE_KINDS.includes(kind) ? `/workouts/latest?kind=${kind}` : null)
  const { data: workoutPage } = useApiQuery<Page<Workout>>(day && !editing ? `/workouts?from=${day.date}&to=${day.date}` : null)
  const hidden = usePendingDeletes((p) => p.keys)
  const outbox = useOutbox((s) => s.items)
  const stats = statsReply?.items ?? []
  const mine = withQueuedOwn(mineReply?.items ?? [], outbox)
  const routines = (routinesReply?.items ?? []).filter((r) => !hidden.has(routineKey(r._id)))
  const latest = latestReply?.workout ?? null
  const lookup = { library, mine, stats }
  const today = todayIn(timeZone)

  useEffect(() => {
    void load()
    void loadLibrary()
    if (!editing) void readDraft().then((d) => { setCarry(d); setDraftRead(true) })
  }, [])

  // The list's flags (kg each, per side) once it has loaded; an edit can open before it has.
  useEffect(() => {
    if (!library) return
    setExercises((list) => list.map((e) => {
      const lib = library.exercises.find((x) => x.key === e.key)
      return lib && (lib.each !== e.each || lib.perSide !== e.perSide) ? { ...e, each: lib.each, perSide: lib.perSide } : e
    }))
  }, [library])

  // The draft: written half a second after each change, only for a new workout (7.4).
  const shape = { v: 1 as const, clientId, startedAt: startedAt ?? Date.now(), kind, sport, minutes, custom, effort, exercises, routineId, alsoRoutine, routineName }
  useEffect(() => {
    if (editing || carry || !draftRead) return
    const t = setTimeout(() => void writeDraft({ ...shape, savedAt: Date.now() }), DRAFT_WRITE_MS)
    return () => clearTimeout(t)
  }, [kind, sport, minutes, custom, effort, exercises, routineId, alsoRoutine, routineName, carry, draftRead])

  const carryOn = (d: WorkoutDraft) => {
    haptics.press()
    setClientId(d.clientId)
    setStartedAt(d.startedAt)
    setKind(d.kind)
    setSport(d.sport)
    setMinutes(d.minutes)
    setCustom(d.custom)
    setEffort(d.effort)
    setExercises(d.exercises)
    setRoutineId(d.routineId)
    setAlsoRoutine(d.alsoRoutine)
    setRoutineName(d.routineName)
    setCarry(null)
  }
  const startFresh = () => {
    haptics.tap()
    void clearDraft()
    setCarry(null)
  }

  const current = (): FillShape => ({ kind, sport, minutes, custom, effort, exercises, routineId })
  const apply = (s: FillShape) => {
    setKind(s.kind)
    setSport(s.sport)
    setMinutes(s.minutes)
    setCustom(s.custom)
    setEffort(s.effort)
    setExercises(s.exercises)
    setRoutineId(s.routineId)
  }
  const fill = (next: FillShape, from: string) => {
    haptics.press()
    const before = current()
    apply(next)
    if (startedAt === null) setStartedAt(Date.now())
    setFilled({ line: filledLine(from, next.exercises.length, next.minutes), before, after: fillPrint(next) })
  }
  const nowPrint = fillPrint(current())
  useEffect(() => {
    if (filled && filled.after !== nowPrint) setFilled(null)
  }, [nowPrint])
  const repeat = () => {
    if (!latest) return
    fill({ kind: latest.kind, sport: latest.sport, minutes: latest.minutes, custom: !MINUTE_CHIPS.includes(latest.minutes), effort: latest.effort, exercises: fromSaved(latest.exercises, lookup) }, repeatLabel(latest).replace('Repeat ', ''))
  }
  const pickRoutine = (r: Routine) => {
    const m = r.minutes ?? minutes
    fill({ kind: r.kind, sport: r.sport, minutes: m, custom: !MINUTE_CHIPS.includes(m), effort: r.effort ?? effort, exercises: fromRoutine(r, lookup), routineId: r._id }, r.name)
  }

  // Field refs, so the keyboard bar can walk kg → reps → the next set, across exercises.
  const fieldRefs = useRef(new Map<string, TextInput>())
  const focusLater = useRef<string | null>(null)
  const order = exercises.flatMap((e, x) => e.sets.flatMap((_, s) => fieldsOf(e).map((f) => `${x}:${s}:${f}`)))
  const focus = (id: string | undefined) => id && fieldRefs.current.get(id)?.focus()
  const navFor = (x: number) => (s: number, f: SetField): FieldNav => {
    const id = `${x}:${s}:${f}`
    const at = order.indexOf(id)
    return {
      register: (input) => {
        if (input) fieldRefs.current.set(id, input)
        else fieldRefs.current.delete(id)
      },
      onPrev: at > 0 ? () => focus(order[at - 1]) : undefined,
      onNext: at >= 0 && at < order.length - 1 ? () => focus(order[at + 1]) : undefined,
    }
  }
  useEffect(() => {
    const id = focusLater.current
    if (!id) return
    focusLater.current = null
    // After the picker has gone, so the keyboard isn't raised under it.
    const t = setTimeout(() => focus(id), 450)
    return () => clearTimeout(t)
  })

  const setSets = (x: number, sets: DraftExercise['sets']) => setExercises((list) => list.map((e, i) => (i === x ? { ...e, sets } : e)))

  const addPicked = (rows: (PickRow & { isNew?: boolean })[]) => {
    setPicking(false)
    if (!rows.length) return
    haptics.select()
    const added = rows.map((r) => ({ ...prefilled(r, stats), ...(r.isNew ? { isNew: true } : {}) }))
    const first = added.findIndex((e) => e.sets.length === 1 && Object.values(e.sets[0]).every((v) => v === ''))
    if (first >= 0) focusLater.current = `${exercises.length + first}:0:${fieldsOf(added[first])[0]}`
    if (startedAt === null) setStartedAt(Date.now())
    setExercises((list) => [...list, ...added])
  }

  const move = (x: number, by: -1 | 1) => setExercises((list) => {
    const to = x + by
    if (to < 0 || to >= list.length) return list
    const next = [...list]
    ;[next[x], next[to]] = [next[to], next[x]]
    return next
  })

  const preview = table
    ? burnedPreview({ table, kind, sport: kind === 'sport' ? sport : null, effort, minutes, weightG: day?.weight.latestG ?? null, weightDay: day?.weight.day ?? null, today, masked, exercises })
    : null
  const sameForEveryEffort = table && kind !== 'other' && (kind !== 'sport' || sport) ? effortDoesNotChange(table, kind, kind === 'sport' ? sport : null) : false
  const problem = exercisesProblem(exercises)
  const routineProblem = alsoRoutine && !routineName.trim() ? 'Name the routine, or turn it off' : null
  const valid = minutes >= 1 && minutes <= 600 && (kind !== 'sport' || !!sport) && !problem && !routineProblem
  const showExercises = showsExercises(kind, exercises.length)
  const startFrom = !editing && EXERCISE_KINDS.includes(kind) && (!!latest?.exercises.length || routines.length > 0)

  const saveRoutine = async () => {
    if (!alsoRoutine || !exercises.length) return
    const body = routineBody(routineName, { kind, sport, minutes, effort, exercises })
    try {
      await sendKeyed(`routine:new:${clientId}`, 'POST', '/routines', body, (idempotencyKey) => post<RoutineReply>('/routines', body, { idempotencyKey }))
      toast.success(`${body.name} saved as a routine`)
    }
    catch (err) {
      toast.error(`The workout is saved, the routine isn't: ${messageOf(err)}`)
    }
  }

  const save = async () => {
    setError(null)
    setBusy(true)
    const list = exercises.map(exerciseBody)
    const body: WorkoutBody = {
      clientId, at: new Date().toISOString(), kind, sport: kind === 'sport' ? sport : null, minutes, effort,
      ...(list.length ? { exercises: list } : {}),
      ...(routineId && list.length ? { routineId } : {}),
    }
    try {
      if (editing) {
        // The time stays as logged; the server works the estimate out again. Exercises go only
        // when they changed, so an edit of minutes sends what it always sent.
        const changed = JSON.stringify(list) !== savedList
        const patch: WorkoutPatchBody = { kind, sport: body.sport, minutes, effort, ...(changed ? { exercises: list } : {}) }
        const path = `/workouts/${editing._id}`
        await sendKeyed(`workout:${editing._id}:edit`, 'PATCH', path, patch, (idempotencyKey) => request<WorkoutReply>('PATCH', path, patch, { idempotencyKey }))
      }
      else if ((await writeOrQueue(`workout:new:${clientId}`, { kind: 'workout', body })) === 'queued') {
        void clearDraft()
        toast.success(alsoRoutine && list.length ? `${QUEUED_MESSAGE} The routine needs a connection, so it wasn't saved.` : QUEUED_MESSAGE)
        router.back()
        return
      }
      if (!editing) void clearDraft()
      haptics.success()
      router.back()
      void saveRoutine()
    }
    catch (err) {
      haptics.error()
      setError(messageOf(err))
      setBusy(false)
    }
  }

  // On an edit, "Last time" would be this very workout when it is your newest session of it.
  const savedSets = new Map((editing?.exercises ?? []).map((e) => [e.key, JSON.stringify(e.sets)]))
  const isOwnSession = (e: DraftExercise) => {
    const stat = stats.find((s) => s.key === e.key && s.measure === e.measure)
    return !!editing && !!stat && stat.lastDay === editing.day && savedSets.get(e.key) === JSON.stringify(stat.lastSets)
  }
  const menuExercise = menuFor === null ? null : exercises[menuFor] ?? null
  const menu$ = usePresented(menuExercise !== null)
  const bodyweightGym = variantFor(kind, exercises) === 'bodyweight'

  return (
    // Its own sheet host: iOS draws this modal over the root, where the app's sheets would sit under it.
    <BottomSheetModalProvider>
      <ScreenScaffold
        title={editing ? 'Edit workout' : 'Add a workout'}
        back="close"
        footer={
          <>
            <FormError message={error} />
            {(problem || routineProblem) && <AppText size="xs" color="inkDim" style={styles.center}>{problem ?? routineProblem}</AppText>}
            {/* A new workout saves offline into the queue; an edit or a delete needs the server. */}
            <Button
              label={offline && editing ? 'Needs a connection' : `Save workout · ${minutes} min`}
              onPress={() => void save()}
              disabled={!valid || (offline && !!editing)}
              loading={busy}
            />
            {editing && (
              <Button
                label="Delete workout"
                variant="dangerGhost"
                size="sm"
                disabled={busy || offline}
                onPress={() => {
                  deleteWorkout(editing)
                  router.back()
                }}
              />
            )}
            {day?.workouts.goal && !editing ? (
              <AppText size="xs" color="inkDim" style={styles.center}>{masked ? 'Workouts this week hidden' : `${weekShown(day, workoutPage?.items ?? [], hidden, outbox, timeZone)} of ${day.workouts.goal} this week before this one`}</AppText>
            ) : null}
          </>
        }
      >
        {carry && (
          <Card style={styles.carry}>
            <View style={styles.carryHead}>
              <Icon name="clock" size={18} containerSize={36} containerRadius={12} container="square" gradient="violet" />
              <View style={styles.flex}>
                <AppText size="sm" weight="black">{carryOnLines(carry, timeZone).title}</AppText>
                <AppText size="xs" color="inkDim">{carryOnLines(carry, timeZone).line}</AppText>
              </View>
            </View>
            <View style={[styles.carryButtons, stacked && styles.column]}>
              <View style={!stacked && styles.flex}><Button label="Carry on" size="sm" onPress={() => carryOn(carry)} /></View>
              <View style={!stacked && styles.flex}><Button label="Start fresh" size="sm" variant="secondary" onPress={startFresh} /></View>
            </View>
          </Card>
        )}

        <View style={styles.kinds}>
          {KINDS.map((k) => (
            <OptionTile
              key={k.kind}
              label={k.label}
              icon={KIND_LOOK[k.kind].icon}
              tint={KIND_LOOK[k.kind].tint}
              selected={k.kind === kind}
              onPress={() => { haptics.select(); setKind(k.kind) }}
            />
          ))}
        </View>
        {kind === 'sport' && (
          <View style={styles.chips}>
            {SPORTS.map((s) => <Chip key={s.sport} label={s.label} size="sm" selected={sport === s.sport} onPress={() => setSport(s.sport)} />)}
          </View>
        )}

        {startFrom && (
          <View style={styles.section}>
            <Caps header>Start from</Caps>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {latest?.exercises.length ? (
                <Chip label={repeatLabel(latest)} icon="repeat" size="sm" onPress={repeat} accessibilityHint="Fills this workout from that one, with Undo" />
              ) : null}
              {routines.map((r) => (
                <Chip key={r._id} label={r.name} icon="layers" size="sm" selected={routineId === r._id} onPress={() => pickRoutine(r)} accessibilityLabel={`${r.name}, routine`} accessibilityHint="Fills this workout from the routine, with Undo" />
              ))}
            </ScrollView>
            {filled && (
              <Card style={styles.filled} accessibilityLiveRegion="polite">
                <Icon name="check" size={16} color="success" />
                <AppText size="xs" weight="bold" style={styles.flex}>{filled.line}</AppText>
                <PressableScale onPress={() => { haptics.tap(); apply(filled.before); setFilled(null) }} scaleTo={0.92} hitSlop={10} accessibilityRole="button" accessibilityLabel="Undo the fill" style={styles.undo}>
                  <AppText size="sm" weight="bold" color="primary">Undo</AppText>
                </PressableScale>
              </Card>
            )}
          </View>
        )}

        {showExercises && (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Caps header>Exercises</Caps>
              {exercises.length > 0 && <AppText size="xs" color="inkDim">{exercises.length}</AppText>}
            </View>
            {exercises.map((e, x) => (
              <ExerciseCard
                key={`${e.key}-${x}`}
                exercise={e}
                lastLine={isOwnSession(e) ? null : lastTimeLine(e, stats, masked, routines)}
                bestYet={!masked && isBestYet(e, stats)}
                stacked={stacked}
                onSets={(sets) => setSets(x, sets)}
                onMenu={() => setMenuFor(x)}
                nav={navFor(x)}
              />
            ))}
            <Button
              label="Add exercise"
              icon="add"
              variant="ghost"
              onPress={() => setPicking(true)}
              disabled={exercises.length >= EXERCISE_CAPS.exercisesPerWorkout}
              hint={exercises.length >= EXERCISE_CAPS.exercisesPerWorkout ? `A workout can have up to ${EXERCISE_CAPS.exercisesPerWorkout} exercises` : undefined}
            />
            {exercises.length > 0 && (
              <Card style={styles.routine}>
                <View style={styles.routineHead}>
                  <View style={styles.flex}>
                    <AppText size="sm" weight="bold">Also save as a routine</AppText>
                    <AppText size="xs" color="inkDim">{offline ? 'Needs a connection' : 'Saved after the workout. Start a workout from it next time.'}</AppText>
                  </View>
                  <Toggle
                    value={alsoRoutine && !offline}
                    disabled={offline}
                    label="Also save as a routine"
                    onValueChange={(on) => {
                      setAlsoRoutine(on)
                      if (on && !routineName.trim()) setRoutineName(defaultRoutineName(kind, today))
                    }}
                  />
                </View>
                {alsoRoutine && !offline && (
                  <Input label="Routine name" value={routineName} onChangeText={(t) => setRoutineName(t.slice(0, EXERCISE_CAPS.routineName))} maxLength={EXERCISE_CAPS.routineName} />
                )}
              </Card>
            )}
          </View>
        )}

        <View style={styles.section}>
          <Caps header>Minutes</Caps>
          <View style={styles.chips}>
            {MINUTE_CHIPS.map((m) => <Chip key={m} label={String(m)} size="sm" selected={!custom && minutes === m} onPress={() => { setCustom(false); setMinutes(m) }} />)}
            <Chip label="Other..." size="sm" selected={custom} onPress={() => setCustom(true)} />
          </View>
          {custom && (
            <Input
              value={String(minutes)}
              onChangeText={(v) => setMinutes(Math.min(600, Number(v.replace(/\D/g, '')) || 0))}
              keyboardType="number-pad"
              accessibilityLabel="Minutes"
              rightSlot={<AppText size="sm" color="inkDim">min</AppText>}
            />
          )}
        </View>

        <View style={styles.section}>
          <Caps header>Effort</Caps>
          <SegmentedControl
            segments={[{ key: 'easy', label: 'Easy' }, { key: 'moderate', label: 'Moderate' }, { key: 'hard', label: 'Hard' }]}
            value={effort}
            onChange={setEffort}
            accessibilityLabel="Effort"
          />
          {sameForEveryEffort && sport && <AppText size="xs" color="inkDim">Effort doesn't change the estimate for {SPORTS.find((s) => s.sport === sport)?.label.toLowerCase()}.</AppText>}
          {bodyweightGym && <AppText size="xs" color="inkDim">Hard: little rest, like burpees or circuits.</AppText>}
        </View>

        {preview && (
          <Card style={styles.estimate} accessible={preview.kind !== 'needs-weight'} accessibilityLabel={preview.kind === 'estimate' ? `${preview.spoken}${exercises.length ? ". Sets and reps don't change this estimate. Time and effort do." : ''}` : preview.line}>
            <Icon name={preview.kind === 'needs-weight' ? 'weight' : 'burned'} size={18} containerSize={38} containerRadius={12} container="square" gradient="amber" />
            <View style={styles.flex}>
              <AppText size="sm" weight="black">
                {preview.line}
                {preview.kind === 'estimate' && <AppText size="xs" weight="bold" color="inkDim"> · estimate</AppText>}
              </AppText>
              {preview.kind === 'estimate' && <AppText size="xs" color="inkDim">{preview.under}</AppText>}
              {preview.kind === 'estimate' && exercises.length > 0 && <AppText size="xs" weight="bold" color="inkSecondary">Sets and reps don't change this estimate. Time and effort do.</AppText>}
              {preview.kind === 'needs-weight' && <AppText size="xs" color="inkDim">The workout saves without it.</AppText>}
            </View>
            {preview.kind === 'needs-weight' && (
              <PressableScale onPress={() => router.push('/add-weight')} scaleTo={0.9} accessibilityRole="link" accessibilityLabel="Add weight" hitSlop={8}>
                <AppText size="sm" weight="bold" color="primary">Add weight</AppText>
              </PressableScale>
            )}
          </Card>
        )}
      </ScreenScaffold>

      <ExercisePicker
        open={picking}
        library={library}
        mine={mine}
        stats={stats}
        taken={new Set(exercises.map((e) => e.key))}
        pendingOwn={exercises.filter((e) => e.isNew)}
        room={EXERCISE_CAPS.exercisesPerWorkout - exercises.length}
        onAdd={addPicked}
        onClose={() => setPicking(false)}
      />
      <AppSheet ref={menu$} onDismiss={() => setMenuFor(null)}>
        {menuExercise && menuFor !== null && (
          <>
            <AppText size="lg" weight="black" accessibilityRole="header">{menuExercise.name}</AppText>
            <Button label="Move up" variant="secondary" icon="chevronLeft" disabled={menuFor === 0} onPress={() => { move(menuFor, -1); setMenuFor(null) }} />
            <Button label="Move down" variant="secondary" icon="chevronRight" disabled={menuFor === exercises.length - 1} onPress={() => { move(menuFor, 1); setMenuFor(null) }} />
            {menuExercise.measure !== 'weight' && (
              <Button
                label={menuExercise.showAdded ? 'Remove added weight' : 'Add weight to sets'}
                variant="secondary"
                icon="weight"
                onPress={() => {
                  const on = !menuExercise.showAdded
                  setExercises((list) => list.map((e, i) => (i === menuFor ? { ...e, showAdded: on, sets: on ? e.sets : e.sets.map((s) => ({ ...s, added: '' })) } : e)))
                  setMenuFor(null)
                }}
              />
            )}
            <Button label="Remove exercise" variant="dangerGhost" icon="delete" onPress={() => { haptics.tap(); setExercises((list) => list.filter((_, i) => i !== menuFor)); setMenuFor(null) }} />
          </>
        )}
      </AppSheet>
    </BottomSheetModalProvider>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  column: { flexDirection: 'column' },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chipRow: { gap: spacing.xs, paddingRight: spacing.lg },
  section: { gap: spacing.sm },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  estimate: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  center: { textAlign: 'center' },
  carry: { gap: spacing.md },
  carryHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  carryButtons: { flexDirection: 'row', gap: spacing.sm },
  filled: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  undo: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  routine: { gap: spacing.md },
  routineHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
})
