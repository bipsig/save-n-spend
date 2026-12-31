import type { NutrientKey, Nutrients, TargetKinds, User } from "@snack-n-sweat/types";
import { DEFAULT_KIND } from "../data/nutrients";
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
    ...targetsDto(u),
});

/** A stored kind map: only the kinds there. `nutrientMap` keeps numbers, so it can't read this one. */
const kindMap = (stored: TargetKinds | null | undefined): TargetKinds => {
    const plain = stored && typeof (stored as { toObject?: unknown }).toObject === "function" ? (stored as unknown as { toObject: () => Record<string, unknown> }).toObject() : stored ?? {};
    return Object.fromEntries(Object.entries(plain).filter(([, v]) => v === "reach" || v === "limit")) as TargetKinds;
};

/** SNW-113: a kind for every target, the stored one or the nutrient's default; `{}` with none. */
export const kindsFor = (targets: Nutrients, stored: TargetKinds | null | undefined): TargetKinds => {
    const have = kindMap(stored);
    return Object.fromEntries((Object.keys(targets) as NutrientKey[]).map((k) => [k, have[k] ?? DEFAULT_KIND[k]]));
};

/** The user's targets and their kinds as every reply sends them. Read both fields. */
export const targetsDto = (u: Pick<IUser, "nutrientTargets" | "nutrientTargetKinds"> | null | undefined): { nutrientTargets: Nutrients; nutrientTargetKinds: TargetKinds } => {
    const nutrientTargets = nutrientMap(u?.nutrientTargets);
    return { nutrientTargets, nutrientTargetKinds: kindsFor(nutrientTargets, u?.nutrientTargetKinds) };
};

/** A stored nutrient map as the contract sends it: only the numbers there, so a blank stays absent, never 0 or null. */
export const nutrientMap = <K extends string>(stored: Partial<Record<K, number | null>> | null | undefined): Partial<Record<K, number>> => {
    // A hydrated document's sub-schema carries Mongoose's own fields; its plain copy doesn't.
    const plain = stored && typeof (stored as { toObject?: unknown }).toObject === "function" ? (stored as unknown as { toObject: () => Record<string, unknown> }).toObject() : stored ?? {};
    return Object.fromEntries(Object.entries(plain).filter(([, v]) => typeof v === "number")) as Partial<Record<K, number>>;
};

/** A Date as ISO 8601, or null. */
export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
