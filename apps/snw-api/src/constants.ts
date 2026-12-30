// Decision-sensitive values in one place (plan review 1.7).

/** The notice the app shows at sign-up. A higher number than a user's → 403 consent_update_required until they agree again. */
export const CURRENT_NOTICE_VERSION = 1;

/** JWT audience: a Snack n Sweat token says it is one, and nothing else is accepted. */
export const TOKEN_AUDIENCE = "snack-n-sweat";
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_DAYS = 30;
/** Signed-in phones per user; the oldest session goes when an 11th signs in. */
export const MAX_SESSIONS = 10;
/** Rotated refresh tokens remembered per session for reuse detection. */
export const RETIRED_TOKENS_KEPT = 20;

/** Caps (design 3). Each is a zod check or a count, with a plain message. */
export const CAPS = {
    itemsPerMeal: 20,
    mealText: 300,
    itemKcal: 5_000,
    mealKcal: 10_000,
    mealsPerDay: 50,
    usualMeals: 30,
    myFoods: 500,
    workoutsPerDay: 20,
    workoutNote: 140,
    exercisesPerWorkout: 20,
    setsPerExercise: 20,
    setsPerWorkout: 100,
    repsPerSet: 1_000,
    /** Grams, for an exercise counted in reps and weight. */
    weightGPerSet: 500_000,
    /** Grams, added to a bodyweight or timed set (a vest, a plate on a belt). */
    addedWeightG: 300_000,
    secondsPerSet: 7_200,
    myExercises: 200,
    myExerciseName: 40,
    routines: 20,
    routineName: 40,
    /** How far back Repeat looks for your last workout of a kind. */
    latestDays: 60,
    /** Longest range an exercise's history reads at once: 5 years. */
    historyDays: 1_830,
    /** Sessions an exercise's history sends at most, newest first. */
    historySessions: 2_000,
    /** Longest range a list reads at once. */
    listDays: 92,
} as const;

/** Per-user limits on data routes, a minute each. */
export const USER_READS_PER_MINUTE = 120;
export const USER_WRITES_PER_MINUTE = 30;
