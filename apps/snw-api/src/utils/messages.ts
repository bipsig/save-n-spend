// One sentence per situation, so the same case always reads the same. The rules are Save n
// Spend's: one plain sentence in sentence case; no "!", no trailing full stop; ". " between two
// sentences; the app's words; never field names, ids, figures, food names, emails, library or
// HTTP text.

import { CAPS } from "../constants";

/** `notFound("meal")` → "That meal doesn't exist any more". For an id in the URL. */
export const notFound = (thing: string): string => `That ${thing} doesn't exist any more`;

/** A body field naming something that isn't the user's. */
export const invalidReference = (label: string, things?: string): string =>
    `${label} isn't one of ${things ? `your ${things}` : "yours"} any more. Pick another`;

/** `duplicate("an account with this email")` → "You already have an account with this email". */
export const duplicate = (thing: string): string => `You already have ${thing}`;

export const MESSAGES = {
    internal: "Something went wrong on our side. Please try again",
    routeNotFound: "This part of the app needs an update",
    invalidJson: "The request couldn't be read. Please update the app",
    bodyTooLarge: "That's too big to send",
    unexpectedField: "This request had something the server didn't expect. Please update the app",
    duplicateGeneric: "A record with this value already exists",
    paused: "Snack n Sweat is paused. Your entries are safe",
    rateLimitedAuth: "Too many tries. Wait a few minutes and try again",
    rateLimited: "Too many requests. Wait a minute and try again",
    rateLimitedExport: "Too many exports. Try again in an hour",
    rateLimitedReports: "Too many error reports. Try again in an hour",
    idempotencyInProgress: "This is still being saved. Wait a moment and try again",
    idempotencyMismatch: "This doesn't match what was sent before. Please update the app",
    alreadySaved: "This was already saved",
    emailTaken: "An account with this email already exists. Sign in instead",
    wrongCredentials: "That email and password don't match",
    wrongPassword: "That password isn't right",
    futureDay: "That date is in the future",
    futureMonth: "That month is in the future",
    weekStartsMonday: "A week starts on a Monday",
    weekNotOver: "That week hasn't finished yet",
    mealSaved: "This meal is already saved",
    workoutSaved: "This workout is already saved",
    mealsPerDayCap: `You can log up to ${CAPS.mealsPerDay} meals a day`,
    usualMealsCap: `You can keep up to ${CAPS.usualMeals} usual meals`,
    myFoodsCap: `You can keep up to ${CAPS.myFoods} of your own dishes`,
    workoutsPerDayCap: `You can log up to ${CAPS.workoutsPerDay} workouts a day`,
    exercisesCap: `A workout can have up to ${CAPS.exercisesPerWorkout} exercises`,
    setsPerExerciseCap: `An exercise can have up to ${CAPS.setsPerExercise} sets`,
    setsPerWorkoutCap: `A workout can have up to ${CAPS.setsPerWorkout} sets`,
    noSets: "Add at least one set",
    reps: "Reps can be from 1 to 1,000",
    weight: "Weight can be up to 500 kg",
    addedWeight: "Added weight can be up to 300 kg",
    seconds: "A set can be up to 2 hours",
    repsNeeded: "Each set needs its reps",
    weightNeeded: "Each set needs its weight",
    secondsNeeded: "Each set needs its time",
    setField: "That set has a figure this exercise doesn't count",
    exerciseTwice: "That exercise is in this workout already. Add sets to that one",
    unknownExercise: "We don't know that exercise",
    newExerciseNeeds: "A new exercise needs its name and whether it uses equipment",
    weightIsNotBodyweight: "An exercise counted in reps and weight uses equipment",
    myExercisesCap: `You have ${CAPS.myExercises} of your own exercises. Delete one to add another`,
    myExerciseName: `A name can be at most ${CAPS.myExerciseName} characters`,
    exerciseNameNeeded: "Name is required",
    measureFixed: "An exercise's way of counting can't change",
    routinesCap: `You have ${CAPS.routines} routines. Delete one to save another`,
    routineName: `A name can be at most ${CAPS.routineName} characters`,
    routineNeedsExercise: "Add an exercise to save a routine",
    historyRange: `Pick at most ${CAPS.historyDays.toLocaleString("en-IN")} days`,
    rateLimitedFeedback: "That's a lot of reports for one day. Try again tomorrow",
    rateLimitedRestore: "Too many restores. Try again in an hour",
    feedbackOpenCap: "You have 50 reports waiting. We'll get to them first",
    feedbackBlocked: "You can't send reports from this account",
    feedbackBadKind: "Pick Bug, Idea or Other",
    feedbackBadScreen: "Screen isn't one of the options",
    feedbackBadCrashRef: "The error Ref isn't valid",
    feedbackBadFollowsUp: "The report this adds to isn't valid",
    feedbackWontDoNeedsReply: "Add a reply so they know why",
    feedbackFixedNeedsVersion: "Say which version it's fixed in",
} as const;

/** What breaks the message rules, or [] when it reads right. For tests. */
export const styleProblems = (message: string): string[] => {
    const out: string[] = [];
    if (!message.trim()) out.push("empty");
    if (message.includes("!")) out.push('has "!"');
    if (/\.\s*$/.test(message)) out.push("ends with a full stop");
    if (/ [—–-]{1,2} /.test(message)) out.push('uses " — " between sentences');
    if (!/^[A-Z"“‘']/.test(message)) out.push("doesn't start with a capital");
    if (/\b[a-f0-9]{24}\b/i.test(message)) out.push("has an id");
    if (/\b\d{4,}\b/.test(message)) out.push("has a figure");
    if (/@/.test(message)) out.push("has an email");
    if (/\b(_id|[a-z]+[A-Z][A-Za-z]*)\b/.test(message)) out.push("has a field name");
    if (/\b(zod|mongoose|BSON|ObjectId|Cast to|E11000|Expected [a-z]+, received|HTTP|status code)\b/i.test(message)) out.push("has library or HTTP text");
    return out;
};
