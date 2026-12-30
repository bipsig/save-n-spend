import type { ExerciseTable, LibraryExercise } from "@snack-n-sweat/types";
import table from "./exercises.v1.json";
import { normalizeName } from "./findFood";

// The built-in exercise list (SNW-120 4.3). Workouts store an exercise's key, so a later version
// keeps every key with its measure; names and aliases may change.

export const EXERCISE_TABLE: ExerciseTable = { version: table.version, exercises: table.exercises as LibraryExercise[] };
export const EXERCISES_ETAG = `"exercises-v${table.version}"`;

export const LIBRARY_KEY = /^[a-z][a-z0-9_]{1,39}$/;
/** Your own: `m:` and 10 base-36 characters, made on the phone. */
export const OWN_KEY = /^m:[a-z0-9]{10}$/;

const byKey = new Map(EXERCISE_TABLE.exercises.map((e) => [e.key, e]));
export const libraryExercise = (key: string): LibraryExercise | undefined => byKey.get(key);

/** Every built-in name and alias, normalised, to the name it belongs to. */
const taken = new Map<string, string>();
for (const e of EXERCISE_TABLE.exercises) for (const n of [e.name, ...e.aliases]) taken.set(normalizeName(n), e.name);

/** The built-in exercise an own name would read as, or undefined. */
export const libraryNameFor = (name: string): string | undefined => taken.get(normalizeName(name));
