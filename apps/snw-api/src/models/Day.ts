import { Schema, type Types } from "mongoose";
import { snwConnection } from "../config/db";

/** One per day with water logged. */
export interface IDay {
    userId: Types.ObjectId;
    day: string;
    waterGlasses: number;
}

const DaySchema = new Schema<IDay>({
    userId: { type: Schema.Types.ObjectId, required: true },
    day: { type: String, required: true },
    waterGlasses: { type: Number, default: 0 },
}, { versionKey: false });

DaySchema.index({ userId: 1, day: 1 }, { unique: true });

export default snwConnection.model<IDay>("Day", DaySchema, "snw_days");
