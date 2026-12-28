import { z } from "./z";
import { CAPS } from "../constants";
import { clientId, idParams, instant, rangeQuery } from "./mealSchema";

const kind = z.enum(["walk", "run", "cycle", "gym", "yoga", "swim", "sport", "other"]);
const sport = z.enum(["badminton", "cricket", "football", "tennis", "table_tennis", "basketball", "volleyball"]);
const effort = z.enum(["easy", "moderate", "hard"]);
const minutes = z.number().int().min(1, "Minutes is too small").max(600, "A workout can be at most 600 minutes");
const note = z.string().trim().max(CAPS.workoutNote, `A note can be at most ${CAPS.workoutNote} characters`).nullable();

const workoutBody = z.object({
    clientId,
    at: instant,
    kind,
    sport: sport.nullable().optional(),
    minutes,
    effort,
    note: note.optional(),
});

const workoutPatchBody = z.object({
    at: instant.optional(),
    kind: kind.optional(),
    sport: sport.nullable().optional(),
    minutes: minutes.optional(),
    effort: effort.optional(),
    note: note.optional(),
});

export const SPORT_NEEDED = "Pick the sport";
export const SPORT_ONLY_FOR_SPORT = "A sport goes only with the Sport kind";

export const createWorkoutSchemas = { body: workoutBody };
export const patchWorkoutSchemas = { params: idParams, body: workoutPatchBody };
export const workoutIdSchemas = { params: idParams };
export const listWorkoutSchemas = { query: rangeQuery };
