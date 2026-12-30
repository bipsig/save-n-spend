import { Schema, type Types } from "mongoose";
import type { OwnNutrients } from "@snack-n-sweat/types";
import { snwConnection } from "../config/db";
import { OWN_NUTRIENT_KEYS } from "../data/nutrients";

/** A user's own figure for a dish ("Use this for poha next time"). `key` is the normalised dish name. */
export interface IMyFood {
    userId: Types.ObjectId;
    key: string;
    label: string;
    unit: string;
    grams: number | null;
    kcalPerUnit: number;
    /** Per unit, in 1/1000 units, sparse (a key not typed isn't stored). Absent when none was typed. */
    nutrientsPerUnit?: OwnNutrients;
    createdAt: Date;
    updatedAt: Date;
}

const MyFoodSchema = new Schema<IMyFood>({
    userId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    label: { type: String, required: true },
    unit: { type: String, required: true },
    grams: { type: Number, default: null },
    kcalPerUnit: { type: Number, required: true },
    nutrientsPerUnit: { type: new Schema(Object.fromEntries(OWN_NUTRIENT_KEYS.map((k) => [k, { type: Number }])), { _id: false }), default: undefined },
}, { timestamps: true, versionKey: false });

MyFoodSchema.index({ userId: 1, key: 1 }, { unique: true });

export default snwConnection.model<IMyFood>("MyFood", MyFoodSchema, "snw_myfoods");
