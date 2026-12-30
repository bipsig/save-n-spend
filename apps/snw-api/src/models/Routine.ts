import { Schema, type Types } from "mongoose";
import type { Effort, Sport, WorkoutKind } from "@snack-n-sweat/types";
import { snwConnection } from "../config/db";
import { WorkoutExerciseSchema, type IWorkoutExercise } from "./Workout";

/** A saved list of exercises to start a workout from (SNW-120 4.5), the twin of a usual meal. */
export interface IRoutine {
    userId: Types.ObjectId;
    name: string;
    kind: WorkoutKind;
    sport: Sport | null;
    minutes: number | null;
    effort: Effort | null;
    exercises: IWorkoutExercise[];
    uses: number;
    lastUsedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

const RoutineSchema = new Schema<IRoutine>({
    userId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    kind: { type: String, enum: ["walk", "run", "cycle", "gym", "yoga", "swim", "sport", "other"], required: true },
    sport: { type: String, enum: ["badminton", "cricket", "football", "tennis", "table_tennis", "basketball", "volleyball", null], default: null },
    minutes: { type: Number, default: null },
    effort: { type: String, enum: ["easy", "moderate", "hard", null], default: null },
    exercises: { type: [WorkoutExerciseSchema], required: true },
    uses: { type: Number, default: 0 },
    lastUsedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

RoutineSchema.index({ userId: 1, lastUsedAt: -1 });

export default snwConnection.model<IRoutine>("Routine", RoutineSchema, "snw_routines");
