import { Schema, type Types } from "mongoose";
import type { NutrientMiss, Nutrients, NutrientUntracked } from "@snack-n-sweat/types";
import { snwConnection } from "../config/db";
import { NUTRIENT_KEYS } from "../data/nutrients";

export interface IMealItem {
    name: string;
    foodId: string | null;
    source: "usda" | "recipe" | "guess" | "mine";
    qty: number;
    unit: string;
    grams: number;
    kcal: number;
}

/** A logged meal's item: what the phone sent, plus the nutrients the server worked out. */
export interface ILoggedItem extends IMealItem {
    nutrients?: { n?: Nutrients; untracked?: NutrientUntracked };
}

const itemFields = {
    name: { type: String, required: true },
    foodId: { type: String, default: null },
    source: { type: String, enum: ["usda", "recipe", "guess", "mine"], required: true },
    qty: { type: Number, required: true },
    unit: { type: String, required: true },
    grams: { type: Number, required: true },
    kcal: { type: Number, required: true },
} as const;

/** Usual meals keep this shape; they store no nutrients (worked out when one is logged). */
export const MealItemSchema = new Schema<IMealItem>(itemFields, { _id: false });

// Sparse: a key that isn't known is not stored. Number takes whatever Mongo returns (the driver stores these integers as Int32), and a sum stays safe.
const perNutrient = () => new Schema(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, { type: Number }])), { _id: false });

const LoggedItemSchema = new Schema<ILoggedItem>({
    ...itemFields,
    nutrients: {
        type: new Schema({ n: perNutrient(), untracked: { type: String, enum: ["edited", "guess", "noFigures"] } }, { _id: false }),
        default: undefined,
    },
}, { _id: false });

export interface IMeal {
    userId: Types.ObjectId;
    /** Cut from `eatenAt` in the user's zone when saved. */
    day: string;
    eatenAt: Date;
    slot: "breakfast" | "lunch" | "dinner" | "snack";
    text: string | null;
    parser: "model" | "rules" | "picker" | "usual";
    items: ILoggedItem[];
    /** Σ items' kcal, worked out by the server. */
    kcal: number;
    /** Worked out by the server from the items when saved; absent on meals saved before nutrients. */
    nutrients?: { v: number; n?: Nutrients; miss?: NutrientMiss };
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
    items: { type: [LoggedItemSchema], required: true },
    kcal: { type: Number, required: true },
    nutrients: {
        type: new Schema({ v: { type: Number, required: true }, n: perNutrient(), miss: perNutrient() }, { _id: false }),
        default: undefined,
    },
    clientId: { type: String, required: true },
}, { timestamps: true, versionKey: false });

MealSchema.index({ userId: 1, day: -1 });
MealSchema.index({ userId: 1, clientId: 1 }, { unique: true });

export default snwConnection.model<IMeal>("Meal", MealSchema, "snw_meals");
