import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

/** A user's own figure for a dish ("Use this for poha next time"). `key` is the normalised dish name. */
export interface IMyFood {
    userId: Types.ObjectId;
    key: string;
    label: string;
    unit: string;
    grams: number | null;
    kcalPerUnit: number;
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
}, { timestamps: true, versionKey: false });

MyFoodSchema.index({ userId: 1, key: 1 }, { unique: true });

export default snwConnection.model<IMyFood>("MyFood", MyFoodSchema, "snw_myfoods");
