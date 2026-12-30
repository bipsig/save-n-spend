import type { ExerciseMeasure, ExerciseSet } from "@snack-n-sweat/types";

// A verbatim copy of snw-api's services/exerciseMath.ts (SNW-120 4.2), checked by the same
// exercises.cases.json, so "Best yet" on the entry agrees with the server's best. Added weight on
// a bodyweight or timed set is shown but never counted here, so a weighted pull-up never mixes
// with plain ones.

const counted = (measure: ExerciseMeasure, sets: ExerciseSet[]): ExerciseSet[] =>
    measure === "weight" ? sets : sets.filter((s) => s.weightG === undefined);

/** The heaviest set (a tie goes to more reps), the most reps, or the longest hold; the first on a full tie. */
export const bestOf = (measure: ExerciseMeasure, sets: ExerciseSet[]): ExerciseSet | null => {
    let best: ExerciseSet | null = null;
    for (const s of counted(measure, sets)) {
        if (!best) best = s;
        else if (measure === "weight") {
            if ((s.weightG ?? 0) > (best.weightG ?? 0) || (s.weightG === best.weightG && (s.reps ?? 0) > (best.reps ?? 0))) best = s;
        }
        else if (measure === "reps" ? (s.reps ?? 0) > (best.reps ?? 0) : (s.seconds ?? 0) > (best.seconds ?? 0)) best = s;
    }
    return best;
};

/** Σ reps × grams for `weight`, total reps for `reps`, total seconds for `time`. The three never add up together. */
export const volumeOf = (measure: ExerciseMeasure, sets: ExerciseSet[]): number =>
    counted(measure, sets).reduce((n, s) => n + (measure === "weight" ? (s.reps ?? 0) * (s.weightG ?? 0) : measure === "reps" ? s.reps ?? 0 : s.seconds ?? 0), 0);
