import type { Activity, ActivityTable, Effort, Sport, WorkoutKind } from "@snack-n-sweat/types";
import table from "../data/activities.v1.json";

// The Compendium activity table (design 11.2, 11.3): one real Compendium activity per kind, sport
// and effort, with its published MET (× 10). Never an average or an in-between value.

export const ACTIVITY_TABLE: ActivityTable = { version: table.version, activities: table.activities as Activity[] };
export const ACTIVITIES_ETAG = `"activities-v${table.version}"`;

/** The activity for a workout, or null for Other (no estimate). */
export const activityFor = (kind: WorkoutKind, sport: Sport | null, effort: Effort): Activity | null =>
    ACTIVITY_TABLE.activities.find((a) => a.kind === kind && a.sport === (kind === "sport" ? sport : null) && a.effort === effort) ?? null;

/**
 * kcal = MET × kg × hours, the gross figure (design 11.1), rounded to the nearest 10 because it
 * is not good to the last kcal. 45 min of badminton, social (5.5 MET) at 71.4 kg → 290.
 */
export const burnedKcal = (met10: number, weightG: number, minutes: number): number =>
    Math.round((met10 * weightG * minutes) / (10 * 1000 * 60) / 10) * 10;
