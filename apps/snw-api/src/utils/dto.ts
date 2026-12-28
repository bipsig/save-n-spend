import type { User } from "@snack-n-sweat/types";
import type { IUser } from "../models/User";

/** The user as the contract sends it: no password hash, no revocation time. */
export const userDto = (u: IUser & { _id: unknown }): User => ({
    _id: String(u._id),
    email: u.email,
    name: u.name ?? null,
    timeZone: u.timeZone,
    since: u.createdAt.toISOString(),
    consent: { givenAt: u.consent.givenAt.toISOString(), noticeVersion: u.consent.noticeVersion, adult: true },
    goals: {
        kcalTarget: u.goals?.kcalTarget ?? null,
        workoutsPerWeek: u.goals?.workoutsPerWeek ?? null,
        targetWeightG: u.goals?.targetWeightG ?? null,
        waterGlasses: u.goals?.waterGlasses ?? null,
    },
    useModel: u.useModel,
});

/** A Date as ISO 8601, or null. */
export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
