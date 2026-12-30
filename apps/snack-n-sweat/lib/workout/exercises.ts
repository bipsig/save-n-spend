// A workout's exercises on the entry (SNW-120 4, 7.2, 7.3): the rows being typed, what they are
// saved as, search over the list and your own, last time's sets, and the copy each line says.
// Pure, so it's tested under node. The server decides what is stored; these checks only keep a
// set from being sent that it would refuse.
import type {
  ExerciseMeasure, ExerciseSet, ExerciseStat, ExerciseTable, LibraryExercise, MyExercise, Routine, WorkoutExercise, WorkoutExerciseBody,
} from '@snack-n-sweat/types'
import { normalizeName } from '@/lib/api/data/findFood'
import { dayMonth, weekdayShort } from '@/lib/days'
import { clockText, groupDigits, liftKg } from '@/lib/format/health'
import { bestOf } from './exerciseMath'

/** snw-api's CAPS for exercises (checked against constants.ts by the tests). */
export const EXERCISE_CAPS = {
  exercisesPerWorkout: 20,
  setsPerExercise: 20,
  setsPerWorkout: 100,
  repsPerSet: 1_000,
  weightGPerSet: 500_000,
  addedWeightG: 300_000,
  secondsPerSet: 7_200,
  myExerciseName: 40,
  routineName: 40,
}

/** One set as typed: text, so "12." and "1:0" can sit in a field while it's typed. */
export type DraftSet = { reps: string; kg: string; time: string; added: string }

/** What an exercise row needs to be drawn: the list's flags travel with it. */
export type ExerciseLook = Pick<LibraryExercise, 'key' | 'name' | 'measure' | 'bodyweight' | 'each' | 'perSide'>

export type DraftExercise = ExerciseLook & {
  /** Your own exercise the server doesn't have yet: it's made with the workout (design 9.1, rule 3). */
  isNew?: boolean
  /** The added-weight column on a reps or time exercise. */
  showAdded: boolean
  sets: DraftSet[]
  /** The routine its sets came from, when you have never done it: the line under its name says so. */
  fromRoutine?: string
}

export const blankSet = (): DraftSet => ({ reps: '', kg: '', time: '', added: '' })

export const MEASURE_LABEL: Record<ExerciseMeasure, string> = { reps: 'Reps', weight: 'Weight', time: 'Time' }

/** "Reps · bodyweight", "Weight · kg each · per side", "Time · equipment". */
export const measureLine = (e: Pick<ExerciseLook, 'measure' | 'bodyweight' | 'each' | 'perSide'>): string =>
  [MEASURE_LABEL[e.measure], e.bodyweight ? 'bodyweight' : e.measure === 'weight' ? null : 'equipment', e.each ? 'kg each' : null, e.perSide ? 'per side' : null]
    .filter(Boolean)
    .join(' · ')

// Typed figures → what is stored.

/** Reps, 1 to 1,000, or null. */
export const parseReps = (text: string): number | null => {
  const t = text.trim()
  if (!/^\d{1,4}$/.test(t)) return null
  const n = Number(t)
  return n >= 1 && n <= EXERCISE_CAPS.repsPerSet ? n : null
}

/** kg as typed → grams, rounded to the nearest 10 g ("12.5" → 12,500; "40,004" → 40,000). Null when it isn't a number. */
export const kgToGrams = (text: string): number | null => {
  const t = text.trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{0,3})?$/.test(t)) return null
  return Math.round((Number(t) * 1000) / 10) * 10
}

/** A time as typed → seconds: "1:05" and "65" are 65, "1:02:30" is 3,750. Null when it isn't a time. */
export const parseClock = (text: string): number | null => {
  const t = text.trim().replace('.', ':')
  const parts = t.split(':')
  if (parts.length > 3 || parts.some((p) => !/^\d{1,4}$/.test(p))) return null
  const nums = parts.map(Number)
  if (nums.slice(1).some((n, i) => n > 59 || parts[i + 1].length !== 2)) return null
  return nums.reduce((total, n) => total * 60 + n, 0)
}

/** A stored set as it is typed back into the rows. */
export const draftSet = (measure: ExerciseMeasure, s: ExerciseSet): DraftSet => ({
  reps: s.reps === undefined ? '' : String(s.reps),
  kg: measure === 'weight' && s.weightG !== undefined ? liftKg(s.weightG) : '',
  time: s.seconds === undefined ? '' : clockText(s.seconds),
  added: measure !== 'weight' && s.weightG !== undefined ? liftKg(s.weightG) : '',
})

export const MESSAGES = {
  reps: 'Reps can be from 1 to 1,000',
  weight: 'Weight can be up to 500 kg',
  addedWeight: 'Added weight can be up to 300 kg',
  seconds: 'A set can be up to 2 hours',
  exercisesCap: `A workout can have up to ${EXERCISE_CAPS.exercisesPerWorkout} exercises`,
  setsPerExerciseCap: `An exercise can have up to ${EXERCISE_CAPS.setsPerExercise} sets`,
  setsPerWorkoutCap: `A workout can have up to ${EXERCISE_CAPS.setsPerWorkout} sets`,
}

/** One typed set → the stored set, or what's wrong with it. */
export const setBody = (measure: ExerciseMeasure, d: DraftSet): { set: ExerciseSet } | { problem: string } => {
  const set: ExerciseSet = {}
  if (measure === 'time') {
    if (!d.time.trim()) return { problem: 'add its time' }
    const seconds = parseClock(d.time)
    if (seconds === null || seconds < 1 || seconds > EXERCISE_CAPS.secondsPerSet) return { problem: MESSAGES.seconds }
    set.seconds = seconds
  }
  else {
    if (!d.reps.trim()) return { problem: 'add its reps' }
    const reps = parseReps(d.reps)
    if (reps === null) return { problem: MESSAGES.reps }
    set.reps = reps
  }
  if (measure === 'weight') {
    if (!d.kg.trim()) return { problem: 'add its weight' }
    const g = kgToGrams(d.kg)
    if (g === null || g > EXERCISE_CAPS.weightGPerSet) return { problem: MESSAGES.weight }
    set.weightG = g
  }
  else if (d.added.trim()) {
    const g = kgToGrams(d.added)
    if (g === null || g > EXERCISE_CAPS.addedWeightG) return { problem: MESSAGES.addedWeight }
    // 0 kg added is no added weight.
    if (g > 0) set.weightG = g
  }
  return { set }
}

/** What's in the way of saving, in words, or null. */
export const exercisesProblem = (list: DraftExercise[]): string | null => {
  if (list.length > EXERCISE_CAPS.exercisesPerWorkout) return MESSAGES.exercisesCap
  for (const e of list) {
    if (e.sets.length === 0) return `Add a set to ${e.name}, or remove it`
    if (e.sets.length > EXERCISE_CAPS.setsPerExercise) return MESSAGES.setsPerExerciseCap
  }
  if (list.reduce((n, e) => n + e.sets.length, 0) > EXERCISE_CAPS.setsPerWorkout) return MESSAGES.setsPerWorkoutCap
  for (const e of list) {
    for (const [i, s] of e.sets.entries()) {
      const r = setBody(e.measure, s)
      if ('problem' in r) return `${e.name}, set ${i + 1}: ${r.problem}`
    }
  }
  return null
}

/** The stored sets of a typed exercise (assumes `exercisesProblem` found nothing). */
export const savedSets = (e: Pick<DraftExercise, 'measure' | 'sets'>): ExerciseSet[] =>
  e.sets.flatMap((s) => {
    const r = setBody(e.measure, s)
    return 'set' in r ? [r.set] : []
  })

/** What the phone sends. Name and bodyweight go with every entry, so a queued workout can draw
 *  its row and a new own exercise can be made from it; the server uses its own for a known key. */
export const exerciseBody = (e: DraftExercise): WorkoutExerciseBody => ({ key: e.key, name: e.name, measure: e.measure, bodyweight: e.bodyweight, sets: savedSets(e) })

/** A queued body's exercises, as the row draws them. */
export const exercisesOfBody = (list: WorkoutExerciseBody[] | undefined): WorkoutExercise[] =>
  (list ?? []).map((e) => ({ key: e.key, name: e.name ?? 'Exercise', measure: e.measure, bodyweight: e.bodyweight ?? false, sets: e.sets }))

/** Add set: a copy of the row above, so 3 × 12 at 40 kg is one set typed and two taps. */
export const withSetAdded = (sets: DraftSet[]): DraftSet[] => [...sets, sets.length ? { ...sets[sets.length - 1] } : blankSet()]

/** A new own exercise's key: `m:` and 10 of a-z0-9, made on the phone so it works offline. */
export const newOwnKey = (random: () => number = Math.random): string => {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  return `m:${Array.from({ length: 10 }, () => chars[Math.floor(random() * chars.length) % chars.length]).join('')}`
}

// Rows from the list, your own and your stats.

export type Lookup = { library: ExerciseTable | null; mine: MyExercise[]; stats: ExerciseStat[] }

/** The flags of a key: the list's, else your own, else the stored snapshot's. */
export const lookOf = (key: string, fallback: Omit<ExerciseLook, 'key'>, { library, mine }: Pick<Lookup, 'library' | 'mine'>): ExerciseLook => {
  const lib = library?.exercises.find((e) => e.key === key)
  if (lib) return { key, name: lib.name, measure: lib.measure, bodyweight: lib.bodyweight, each: lib.each, perSide: lib.perSide }
  const own = mine.find((e) => e.key === key)
  return own ? { key, name: own.name, measure: own.measure, bodyweight: own.bodyweight } : { key, ...fallback }
}

const statOf = (key: string, measure: ExerciseMeasure, stats: ExerciseStat[]): ExerciseStat | undefined =>
  stats.find((s) => s.key === key && s.measure === measure)

/**
 * A picked exercise with its sets filled in: last time's when you have done it (in the same
 * measure), else the routine's, else one empty set (design 4.5, 7.2, E15).
 */
export const prefilled = (look: ExerciseLook, stats: ExerciseStat[], routine?: { name: string; sets: ExerciseSet[] }): DraftExercise => {
  const last = statOf(look.key, look.measure, stats)?.lastSets ?? []
  const source = last.length ? last : routine?.sets ?? []
  const sets = source.length ? source.map((s) => draftSet(look.measure, s)) : [blankSet()]
  return {
    ...look,
    showAdded: look.measure !== 'weight' && sets.some((s) => s.added !== ''),
    sets,
    ...(!last.length && routine?.sets.length ? { fromRoutine: routine.name } : {}),
  }
}

/** A saved workout's exercises, as they were saved (an edit, or Repeat). */
export const fromSaved = (list: WorkoutExercise[], lookup: Pick<Lookup, 'library' | 'mine'>): DraftExercise[] =>
  list.map((e) => {
    const look = lookOf(e.key, { name: e.name, measure: e.measure, bodyweight: e.bodyweight }, lookup)
    // A saved workout keeps the name it was saved with; the flags follow the list.
    const sets = e.sets.map((s) => draftSet(e.measure, s))
    return { ...look, name: e.name, measure: e.measure, bodyweight: e.bodyweight, showAdded: e.measure !== 'weight' && sets.some((s) => s.added !== ''), sets }
  })

/** A routine's exercises, each with last time's sets when there are some. */
export const fromRoutine = (routine: Pick<Routine, 'name' | 'exercises'>, lookup: Lookup): DraftExercise[] =>
  routine.exercises.map((e) => {
    const look = lookOf(e.key, { name: e.name, measure: e.measure, bodyweight: e.bodyweight }, lookup)
    return prefilled({ ...look, measure: e.measure, bodyweight: e.bodyweight }, lookup.stats, { name: routine.name, sets: e.sets })
  })

// Search.

export type PickRow = ExerciseLook & {
  group?: LibraryExercise['group']
  own?: boolean
  /** The alias the search matched, when it wasn't the name: `also "dand"`. */
  alias?: string
  lastDay?: string
}

const compact = (s: string) => normalizeName(s).replace(/ /g, '')

/** How well `query` matches a name: 0 starts it, 1 starts a word, 2 is inside, null no match. */
const score = (name: string, q: string, qc: string): number | null => {
  const n = normalizeName(name)
  if (n.startsWith(q) || compact(name).startsWith(qc)) return 0
  if (n.split(' ').some((w) => w.startsWith(q))) return 1
  if (n.includes(q) || compact(name).includes(qc)) return 2
  return null
}

/**
 * The list and your own exercises that match a search, by name and alias, through the same
 * `normalizeName` as dish search; spaces don't matter, so "lat pull down" finds Lat pulldown.
 * Best matches first, then the list's order. An empty search matches nothing.
 */
export const searchExercises = (query: string, library: ExerciseTable | null, mine: MyExercise[]): PickRow[] => {
  const q = normalizeName(query)
  if (!q) return []
  const qc = q.replace(/ /g, '')
  const rows: { row: PickRow; rank: number; at: number }[] = []
  mine.forEach((m, at) => {
    const s = score(m.name, q, qc)
    if (s !== null) rows.push({ row: { key: m.key, name: m.name, measure: m.measure, bodyweight: m.bodyweight, own: true }, rank: s, at })
  })
  library?.exercises.forEach((e, at) => {
    const byName = score(e.name, q, qc)
    const aliases = e.aliases.map((a) => ({ a, s: score(a, q, qc) })).filter((x) => x.s !== null).sort((x, y) => (x.s as number) - (y.s as number))
    const best = byName !== null && (!aliases.length || byName <= (aliases[0].s as number)) ? null : aliases[0]
    const rank = byName ?? best?.s
    if (rank === null || rank === undefined) return
    rows.push({ row: { key: e.key, name: e.name, measure: e.measure, bodyweight: e.bodyweight, each: e.each, perSide: e.perSide, group: e.group, ...(best ? { alias: best.a } : {}) }, rank, at: 1000 + at })
  })
  return rows.sort((a, b) => a.rank - b.rank || a.at - b.at).map((r) => r.row)
}

/** The 8 you did most recently (stats come last done first), as picker rows. */
export const recentRows = (stats: ExerciseStat[], lookup: Pick<Lookup, 'library' | 'mine'>, n = 8): PickRow[] =>
  stats
    .filter((s) => lookup.library?.exercises.some((e) => e.key === s.key && e.measure === s.measure) || lookup.mine.some((m) => m.key === s.key && m.measure === s.measure))
    .slice(0, n)
    .map((s) => ({ ...lookOf(s.key, { name: s.name, measure: s.measure, bodyweight: s.bodyweight }, lookup), own: s.key.startsWith('m:'), lastDay: s.lastDay }))

export const GROUPS: { group: LibraryExercise['group']; label: string }[] = [
  { group: 'chest', label: 'Chest' }, { group: 'back', label: 'Back' }, { group: 'shoulders', label: 'Shoulders' }, { group: 'arms', label: 'Arms' },
  { group: 'legs', label: 'Legs' }, { group: 'core', label: 'Core' }, { group: 'full_body', label: 'Full body' }, { group: 'cardio', label: 'Cardio machines' },
]

/** "Push-ups is in the list already", or null when a new own name is free. */
export const ownNameProblem = (name: string, library: ExerciseTable | null, mine: Pick<MyExercise, 'name'>[]): string | null => {
  const t = name.trim()
  if (!t) return 'Name is required'
  if (t.length > EXERCISE_CAPS.myExerciseName) return `A name can be at most ${EXERCISE_CAPS.myExerciseName} characters`
  const n = normalizeName(t)
  const lib = library?.exercises.find((e) => [e.name, ...e.aliases].some((a) => normalizeName(a) === n))
  if (lib) return `“${lib.name}” is in the list already`
  if (mine.some((m) => normalizeName(m.name) === n)) return `You have “${t}” already`
  return null
}

// What a set and the Last time line read.

/** "40 × 12", "12", "12 (+10 kg)", "1:05". Masked, the figures are dots and the words stay. The
 *  added weight is in brackets so it can't read as one more set beside the " · " between sets. */
export const setText = (measure: ExerciseMeasure, s: ExerciseSet, masked: boolean): string => {
  const dots = '••'
  const added = measure !== 'weight' && s.weightG !== undefined ? ` (+${masked ? dots : liftKg(s.weightG)} kg)` : ''
  if (measure === 'weight') return masked ? `${dots} × ${dots}` : `${liftKg(s.weightG ?? 0)} × ${groupDigits(s.reps ?? 0)}`
  if (measure === 'reps') return `${masked ? dots : groupDigits(s.reps ?? 0)}${added}`
  return `${masked ? dots : clockText(s.seconds ?? 0)}${added}`
}

/** "Mon 28 Dec". */
export const shortDay = (day: string): string => `${weekdayShort(day)} ${dayMonth(day)}`

/**
 * The line under an exercise's name: "Last time · Mon 28 Dec: 40 × 12 · 45 × 10", or the
 * routine its sets came from, or nothing for one you've never done (design 7.2, 11).
 */
export const lastTimeLine = (e: Pick<DraftExercise, 'key' | 'measure' | 'fromRoutine'>, stats: ExerciseStat[], masked: boolean, routines: Pick<Routine, 'name' | 'exercises'>[] = []): string | null => {
  const stat = statOf(e.key, e.measure, stats)
  if (stat?.lastSets.length) return `Last time · ${shortDay(stat.lastDay)}: ${stat.lastSets.map((s) => setText(e.measure, s, masked)).join(' · ')}`
  if (!e.fromRoutine) return null
  const sets = routines.find((r) => r.name === e.fromRoutine)?.exercises.find((x) => x.key === e.key)?.sets ?? []
  return `From ${e.fromRoutine}${sets.length ? `: ${sets.map((s) => setText(e.measure, s, masked)).join(' · ')}` : ''}`
}

/** True when the sets typed beat your stored best, with the server's own rule (E19). Not with no best yet. */
export const isBestYet = (e: Pick<DraftExercise, 'key' | 'measure' | 'sets'>, stats: ExerciseStat[]): boolean => {
  const prior = statOf(e.key, e.measure, stats)?.best
  if (!prior) return false
  const best = bestOf(e.measure, savedSets(e))
  return !!best && bestOf(e.measure, [prior, best]) === best
}

// VoiceOver.

export type SetField = 'kg' | 'reps' | 'time' | 'added'

/** "Set 2, weight, kilograms each", "Set 2, reps", "Set 2, time, minutes and seconds". */
export const fieldLabel = (setNo: number, field: SetField, each = false): string => {
  switch (field) {
    case 'kg': return `Set ${setNo}, weight, kilograms${each ? ' each' : ''}`
    case 'reps': return `Set ${setNo}, reps`
    case 'time': return `Set ${setNo}, time, minutes and seconds`
    case 'added': return `Set ${setNo}, added weight, kilograms`
  }
}

/** The fields of a set, in the order Next walks them. */
export const fieldsOf = (e: Pick<DraftExercise, 'measure' | 'showAdded'>): SetField[] =>
  e.measure === 'weight' ? ['kg', 'reps'] : [e.measure === 'reps' ? 'reps' : 'time', ...(e.showAdded ? (['added'] as SetField[]) : [])]

/** The keyboard bar's middle: "Set 3 · reps". */
export const FIELD_WORD: Record<SetField, string> = { kg: 'kg', reps: 'reps', time: 'time', added: 'added kg' }

/** "Bench press, 3 sets": the card's heading for VoiceOver. */
export const cardHeading = (e: Pick<DraftExercise, 'name' | 'sets'>): string => `${e.name}, ${e.sets.length} ${e.sets.length === 1 ? 'set' : 'sets'}`

/** "6 exercises" on a workout's row. */
export const exercisesWord = (n: number): string => `${n} ${n === 1 ? 'exercise' : 'exercises'}`
