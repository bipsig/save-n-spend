import { Schema, type HydratedDocument } from "mongoose";
import type { Nutrients, TargetKinds } from "@snack-n-sweat/types";
import { snwConnection } from "../config/db";
import { NUTRIENT_KEYS, TARGET_KINDS } from "../data/nutrients";

// A Snack n Sweat account. Unrelated to any Save n Spend account: the same email in both apps is
// two accounts the server never links.
export interface IUser {
    email: string;
    /** bcrypt hash. Never leaves the server. */
    password: string;
    name: string | null;
    timeZone: string;
    consent: { givenAt: Date; noticeVersion: number; adult: true };
    goals: { kcalTarget: number | null; workoutsPerWeek: number | null; targetWeightG: number | null; waterGlasses: number | null };
    /** Where the way to the target weight starts (SNW-72). Set by the server, never sent by the
     *  phone; outside `goals`, as PUT /goals and a restore replace that object whole. */
    targetStart: { day: string; weightG: number } | null;
    useModel: boolean;
    /** Daily nutrient targets (SNW-67), sparse: a key not stored has no target. Absent on accounts that never set one. */
    nutrientTargets?: Nutrients;
    /** SNW-113: a kind per key in `nutrientTargets`, written with every target save. A target
     *  without one reads its nutrient's default. Absent with no targets. */
    nutrientTargetKinds?: TargetKinds;
    /** Access tokens issued at or before this are refused (password change, refresh-token reuse, account closed). */
    tokensValidAfter: Date | null;
    /** Set by DELETE /me: the account is closed and its data kept. Signing in again clears it. */
    deactivatedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

const UserSchema = new Schema<IUser>({
    email: { type: String, required: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    name: { type: String, default: null },
    timeZone: { type: String, required: true },
    consent: {
        givenAt: { type: Date, required: true },
        noticeVersion: { type: Number, required: true },
        adult: { type: Boolean, required: true },
    },
    goals: {
        kcalTarget: { type: Number, default: null },
        workoutsPerWeek: { type: Number, default: null },
        targetWeightG: { type: Number, default: null },
        waterGlasses: { type: Number, default: null },
    },
    targetStart: { type: new Schema({ day: { type: String, required: true }, weightG: { type: Number, required: true } }, { _id: false }), default: null },
    useModel: { type: Boolean, default: true },
    // Kept apart from `goals`, which PUT /goals replaces whole (design 6).
    nutrientTargets: { type: new Schema(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, { type: Number }])), { _id: false }), default: undefined },
    nutrientTargetKinds: { type: new Schema(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, { type: String, enum: TARGET_KINDS }])), { _id: false }), default: undefined },
    tokensValidAfter: { type: Date, default: null },
    deactivatedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

UserSchema.index({ email: 1 }, { unique: true });

export type UserDoc = HydratedDocument<IUser>;
export default snwConnection.model<IUser>("User", UserSchema, "snw_users");
