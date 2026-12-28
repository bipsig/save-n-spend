import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";
import { MealItemSchema, type IMealItem } from "./Meal";

/** A saved meal, shown as a one-tap chip on food entry. */
export interface IUsualMeal {
    userId: Types.ObjectId;
    name: string;
    items: IMealItem[];
    kcal: number;
    uses: number;
    lastUsedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

const UsualMealSchema = new Schema<IUsualMeal>({
    userId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    items: { type: [MealItemSchema], required: true },
    kcal: { type: Number, required: true },
    uses: { type: Number, default: 0 },
    lastUsedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

UsualMealSchema.index({ userId: 1, lastUsedAt: -1 });

export default snwConnection.model<IUsualMeal>("UsualMeal", UsualMealSchema, "snw_usualmeals");
