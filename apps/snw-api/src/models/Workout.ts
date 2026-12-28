import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";
import type { Effort, Sport, WorkoutKind } from "@snack-n-sweat/types";

export interface IWorkout {
    userId: Types.ObjectId;
    day: string;
    at: Date;
    kind: WorkoutKind;
    sport: Sport | null;
    minutes: number;
    effort: Effort;
    note: string | null;
    /** Stored when saved, so a later weight never quietly rewrites a past workout. */
    activityCode: string | null;
    met10: number | null;
    weightGUsed: number | null;
    weightDayUsed: string | null;
    kcalBurned: number | null;
    clientId: string;
    createdAt: Date;
    updatedAt: Date;
}

const WorkoutSchema = new Schema<IWorkout>({
    userId: { type: Schema.Types.ObjectId, required: true },
    day: { type: String, required: true },
    at: { type: Date, required: true },
    kind: { type: String, enum: ["walk", "run", "cycle", "gym", "yoga", "swim", "sport", "other"], required: true },
    sport: { type: String, enum: ["badminton", "cricket", "football", "tennis", "table_tennis", "basketball", "volleyball", null], default: null },
    minutes: { type: Number, required: true },
    effort: { type: String, enum: ["easy", "moderate", "hard"], required: true },
    note: { type: String, default: null },
    activityCode: { type: String, default: null },
    met10: { type: Number, default: null },
    weightGUsed: { type: Number, default: null },
    weightDayUsed: { type: String, default: null },
    kcalBurned: { type: Number, default: null },
    clientId: { type: String, required: true },
}, { timestamps: true, versionKey: false });

WorkoutSchema.index({ userId: 1, day: -1 });
WorkoutSchema.index({ userId: 1, clientId: 1 }, { unique: true });

export default snwConnection.model<IWorkout>("Workout", WorkoutSchema, "snw_workouts");
