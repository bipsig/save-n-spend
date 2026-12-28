import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

/** One weight a day; a second entry that day replaces the first. Also feeds the burned estimate. */
export interface IWeight {
    userId: Types.ObjectId;
    day: string;
    weightG: number;
    at: Date;
}

const WeightSchema = new Schema<IWeight>({
    userId: { type: Schema.Types.ObjectId, required: true },
    day: { type: String, required: true },
    weightG: { type: Number, required: true },
    at: { type: Date, default: () => new Date() },
}, { versionKey: false });

WeightSchema.index({ userId: 1, day: 1 }, { unique: true });

export default snwConnection.model<IWeight>("Weight", WeightSchema, "snw_weights");
