import { z } from "./z";
import { CAPS } from "../constants";
import { LIBRARY_KEY, OWN_KEY } from "../data/exercises";
import { MESSAGES } from "../utils/messages";
import { clientId, dayKey, idParams, instant, rangeQuery } from "./mealSchema";
import { objectId } from "./fields";

const kind = z.enum(["walk", "run", "cycle", "gym", "yoga", "swim", "sport", "other"]);
const sport = z.enum(["badminton", "cricket", "football", "tennis", "table_tennis", "basketball", "volleyball"]);
const effort = z.enum(["easy", "moderate", "hard"]);
const minutes = z.number().int().min(1, "Minutes is too small").max(600, "A workout can be at most 600 minutes");
const note = z.string().trim().max(CAPS.workoutNote, `A note can be at most ${CAPS.workoutNote} characters`).nullable();

export const measure = z.enum(["reps", "weight", "time"]);
export const exerciseKey = z.string().refine((k) => LIBRARY_KEY.test(k) || OWN_KEY.test(k), MESSAGES.unknownExercise);
export const exerciseName = z.string().trim().min(1, MESSAGES.exerciseNameNeeded).max(CAPS.myExerciseName, MESSAGES.myExerciseName);

const exerciseSet = z.object({
    reps: z.number().int(MESSAGES.reps).min(1, MESSAGES.reps).max(CAPS.repsPerSet, MESSAGES.reps).optional(),
    weightG: z.number().int(MESSAGES.weight).optional(),
    seconds: z.number().int(MESSAGES.seconds).min(1, MESSAGES.seconds).max(CAPS.secondsPerSet, MESSAGES.seconds).optional(),
}).strict();

/** The fields a set of each measure needs and may carry; anything else is refused. */
const SET_RULES = {
    reps: { needs: ["reps"], may: ["weightG"], missing: MESSAGES.repsNeeded },
    weight: { needs: ["reps", "weightG"], may: [], missing: MESSAGES.weightNeeded },
    time: { needs: ["seconds"], may: ["weightG"], missing: MESSAGES.secondsNeeded },
} as const;

const exerciseEntry = z.object({
    key: exerciseKey,
    name: exerciseName.optional(),
    measure,
    bodyweight: z.boolean().optional(),
    sets: z.array(exerciseSet).min(1, MESSAGES.noSets).max(CAPS.setsPerExercise, MESSAGES.setsPerExerciseCap),
}).strict().superRefine((e, ctx) => {
    const rule = SET_RULES[e.measure];
    e.sets.forEach((s, i) => {
        const has = Object.keys(s).filter((k) => s[k as keyof typeof s] !== undefined);
        if (rule.needs.some((k) => !has.includes(k))) ctx.addIssue({ code: "custom", path: ["sets", i], message: rule.missing });
        else if (has.some((k) => !(rule.needs as readonly string[]).includes(k) && !(rule.may as readonly string[]).includes(k))) ctx.addIssue({ code: "custom", path: ["sets", i], message: MESSAGES.setField });
        else if (s.weightG !== undefined) {
            // 0 is the bar or machine at its lightest; added weight on a bodyweight or timed set is at least a gram.
            const [min, max, message] = e.measure === "weight" ? [0, CAPS.weightGPerSet, MESSAGES.weight] : [1, CAPS.addedWeightG, MESSAGES.addedWeight];
            if (s.weightG < min || s.weightG > max) ctx.addIssue({ code: "custom", path: ["sets", i, "weightG"], message });
        }
    });
});

export const exercisesBody = z.array(exerciseEntry)
    .max(CAPS.exercisesPerWorkout, MESSAGES.exercisesCap)
    .superRefine((list, ctx) => {
        if (list.reduce((n, e) => n + e.sets.length, 0) > CAPS.setsPerWorkout) ctx.addIssue({ code: "custom", message: MESSAGES.setsPerWorkoutCap });
        const seen = new Set<string>();
        list.forEach((e, i) => {
            if (seen.has(e.key)) ctx.addIssue({ code: "custom", path: [i, "key"], message: MESSAGES.exerciseTwice });
            seen.add(e.key);
        });
    });

const workoutBody = z.object({
    clientId,
    at: instant,
    kind,
    sport: sport.nullable().optional(),
    minutes,
    effort,
    note: note.optional(),
    exercises: exercisesBody.optional(),
    routineId: objectId.optional(),
});

const workoutPatchBody = z.object({
    at: instant.optional(),
    kind: kind.optional(),
    sport: sport.nullable().optional(),
    minutes: minutes.optional(),
    effort: effort.optional(),
    note: note.optional(),
    exercises: exercisesBody.optional(),
});

export const SPORT_NEEDED = "Pick the sport";
export const SPORT_ONLY_FOR_SPORT = "A sport goes only with the Sport kind";

export const createWorkoutSchemas = { body: workoutBody };
export const patchWorkoutSchemas = { params: idParams, body: workoutPatchBody };
export const workoutIdSchemas = { params: idParams };
export const listWorkoutSchemas = { query: rangeQuery };
export const latestWorkoutSchemas = { query: z.object({ kind }) };

const routineName = z.string().trim().min(1, MESSAGES.exerciseNameNeeded).max(CAPS.routineName, MESSAGES.routineName);
const GIVEN = ["kind", "sport", "minutes", "effort", "exercises"] as const;

/** `{ name, fromWorkoutId }`, or `{ name, kind, sport?, minutes?, effort?, exercises }`; never both. */
export const createRoutineSchemas = {
    body: z.object({
        name: routineName,
        fromWorkoutId: objectId.optional(),
        kind: kind.optional(),
        sport: sport.nullable().optional(),
        minutes: minutes.nullable().optional(),
        effort: effort.nullable().optional(),
        exercises: exercisesBody.optional(),
    }).strict().superRefine((b, ctx) => {
        if (b.fromWorkoutId) {
            for (const k of GIVEN) if (b[k] !== undefined) ctx.addIssue({ code: "custom", path: [k], message: MESSAGES.unexpectedField });
            return;
        }
        if (!b.kind) ctx.addIssue({ code: "custom", path: ["kind"], message: "Kind of workout is required" });
        if (!b.exercises?.length) ctx.addIssue({ code: "custom", path: ["exercises"], message: MESSAGES.routineNeedsExercise });
    }),
};
/** A routine in an export file (POST /restore): as given in full, with its uses. */
export const routineFileEntry = z.object({
    name: routineName,
    kind,
    sport: sport.nullable().optional(),
    minutes: minutes.nullable().optional(),
    effort: effort.nullable().optional(),
    exercises: exercisesBody.refine((l) => l.length > 0, MESSAGES.routineNeedsExercise),
    uses: z.number().int().min(0).max(1_000_000).optional(),
    lastUsedAt: z.iso.datetime({ offset: true }).nullable().optional(),
}).strict();
export const patchRoutineSchemas = { params: idParams, body: z.object({ name: routineName.optional(), fromWorkoutId: objectId.optional() }) };
export const routineIdSchemas = { params: idParams };

/** `from` and `to` inclusive, at most 1,830 days. */
export const exerciseHistorySchemas = {
    params: z.object({ key: exerciseKey }),
    query: z.object({ from: dayKey, to: dayKey })
        .refine((q) => q.from <= q.to, { message: "The start date is after the end date", path: ["from"] })
        .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < CAPS.historyDays, { message: MESSAGES.historyRange, path: ["to"] }),
};

const ownKeyParams = z.object({ key: z.string().regex(OWN_KEY) });
export const myExerciseKeySchemas = { params: ownKeyParams };
export const putMyExerciseSchemas = {
    params: ownKeyParams,
    body: z.object({ name: exerciseName, measure, bodyweight: z.boolean() }),
};
