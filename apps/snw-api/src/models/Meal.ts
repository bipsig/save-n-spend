import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

export interface IMealItem {
    name: string;
    foodId: string | null;
    source: "usda" | "recipe" | "guess" | "mine";
    qty: number;
    unit: string;
    grams: number;
    kcal: number;
}

export const MealItemSchema = new Schema<IMealItem>({
    name: { type: String, required: true },
    foodId: { type: String, default: null },
    source: { type: String, enum: ["usda", "recipe", "guess", "mine"], required: true },
    qty: { type: Number, required: true },
    unit: { type: String, required: true },
    grams: { type: Number, required: true },
    kcal: { type: Number, required: true },
}, { _id: false });

export interface IMeal {
    userId: Types.ObjectId;
    /** Cut from `eatenAt` in the user's zone when saved. */
    day: string;
    eatenAt: Date;
    slot: "breakfast" | "lunch" | "dinner" | "snack";
    text: string | null;
    parser: "model" | "rules" | "picker" | "usual";
    items: IMealItem[];
    /** Σ items' kcal, worked out by the server. */
    kcal: number;
    clientId: string;
    createdAt: Date;
    updatedAt: Date;
}

const MealSchema = new Schema<IMeal>({
    userId: { type: Schema.Types.ObjectId, required: true },
    day: { type: String, required: true },
    eatenAt: { type: Date, required: true },
    slot: { type: String, enum: ["breakfast", "lunch", "dinner", "snack"], required: true },
    text: { type: String, default: null },
    parser: { type: String, enum: ["model", "rules", "picker", "usual"], required: true },
    items: { type: [MealItemSchema], required: true },
    kcal: { type: Number, required: true },
    clientId: { type: String, required: true },
}, { timestamps: true, versionKey: false });

MealSchema.index({ userId: 1, day: -1 });
MealSchema.index({ userId: 1, clientId: 1 }, { unique: true });

export default snwConnection.model<IMeal>("Meal", MealSchema, "snw_meals");
