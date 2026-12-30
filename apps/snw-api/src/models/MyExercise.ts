import { Schema, type Types } from "mongoose";
import type { ExerciseMeasure } from "@snack-n-sweat/types";
import { snwConnection } from "../config/db";

/** One of a user's own exercises. `key` is made on the phone; measure and bodyweight never change. */
export interface IMyExercise {
    userId: Types.ObjectId;
    key: string;
    name: string;
    /** `normalizeName(name)`, unique per user. */
    nameKey: string;
    measure: ExerciseMeasure;
    bodyweight: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const MyExerciseSchema = new Schema<IMyExercise>({
    userId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    name: { type: String, required: true },
    nameKey: { type: String, required: true },
    measure: { type: String, enum: ["reps", "weight", "time"], required: true },
    bodyweight: { type: Boolean, required: true },
}, { timestamps: true, versionKey: false });

MyExerciseSchema.index({ userId: 1, key: 1 }, { unique: true });
MyExerciseSchema.index({ userId: 1, nameKey: 1 }, { unique: true });

export default snwConnection.model<IMyExercise>("MyExercise", MyExerciseSchema, "snw_myexercises");
