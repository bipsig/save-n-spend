import type { Activity, ActivityTable, Effort, Sport, WorkoutExercise, WorkoutKind } from "@snack-n-sweat/types";
import table from "../data/activities.v2.json";

// The Compendium activity table (design 11.2, 11.3): one real Compendium activity per kind, sport
// and effort, with its published MET (× 10). Never an average or an in-between value. Variant
// rows come last: a 0.2.0 phone takes the first match on kind, sport and effort.

export const ACTIVITY_TABLE: ActivityTable = { version: table.version, activities: table.activities as Activity[] };
export const ACTIVITIES_ETAG = `"activities-v${table.version}"`;

export type ActivityVariant = NonNullable<Activity["variant"]>;

/** The activity for a workout, or null for Other (no estimate). */
export const activityFor = (kind: WorkoutKind, sport: Sport | null, effort: Effort, variant: ActivityVariant | null = null): Activity | null =>
    ACTIVITY_TABLE.activities.find((a) => a.kind === kind && a.sport === (kind === "sport" ? sport : null) && a.effort === effort && (a.variant ?? null) === variant) ?? null;

/** A Gym workout whose exercises are all bodyweight uses the calisthenics rows (SNW-120 6.2). Sets and reps never count. */
export const variantFor = (kind: WorkoutKind, exercises: Pick<WorkoutExercise, "bodyweight">[] | undefined): ActivityVariant | null =>
    kind === "gym" && exercises?.length && exercises.every((e) => e.bodyweight) ? "bodyweight" : null;

/**
 * kcal = MET × kg × hours, the gross figure (design 11.1), rounded to the nearest 10 because it
 * is not good to the last kcal. 45 min of badminton, social (5.5 MET) at 71.4 kg → 290.
 */
export const burnedKcal = (met10: number, weightG: number, minutes: number): number =>
    Math.round((met10 * weightG * minutes) / (10 * 1000 * 60) / 10) * 10;
