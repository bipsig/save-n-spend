import { parseOptions, z } from "./z";
import type { NutrientKey } from "@snack-n-sweat/types";
import { NUTRIENT_CEILING, NUTRIENT_KEYS, NUTRIENTS, OWN_NUTRIENT_KEYS, TARGET_KINDS } from "../data/nutrients";

// Nutrient amounts as a body sends them (SNW-67 design 6, 7.1): 1/1000 of each unit, sparse.
// Its own file so mealSchema (own figures) and nutrientSchema (targets) both import it.

const INFO = Object.fromEntries(NUTRIENTS.map((x) => [x.key, x])) as Record<NutrientKey, (typeof NUTRIENTS)[number]>;

/** One amount up to the ceiling: a target is above 0, a label's figure can be 0. */
const amount = (key: NutrientKey, target: boolean) => z.number()
    .int(`${INFO[key].name} can have at most 3 decimals`)
    .min(target ? 1 : 0, target ? `${INFO[key].name}'s target is more than 0. Remove it instead` : `${INFO[key].name} can't be negative`)
    .max(NUTRIENT_CEILING[key] * 1000, `That's more than ${NUTRIENT_CEILING[key].toLocaleString("en-IN")} ${INFO[key].unit}`);

/** Only the keys sent; an unknown key is a 400, so a typo in a key never saves silently. */
const nutrientMap = (keys: readonly NutrientKey[], target: boolean) =>
    z.object(Object.fromEntries(keys.map((k) => [k, amount(k, target).optional()]))).strict();

/** PUT /nutrient-targets: the whole set, replaced. `{}` clears every target. */
export const nutrientTargetsBody = nutrientMap(NUTRIENT_KEYS, true);

export const KIND_MESSAGES = {
    unknown: "A target is Reach or Limit",
    noTarget: (key: NutrientKey) => `${INFO[key].name} has a kind but no target`,
};

/** SNW-113: a kind per nutrient key, only the keys sent. */
export const targetKindsMap = z.object(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, z.enum(TARGET_KINDS, KIND_MESSAGES.unknown).optional()]))).strict();

/** Each key in `kinds` that `targets` lacks, as an issue at `kinds.<key>`. */
export const kindsWithoutTarget = (targets: Partial<Record<NutrientKey, unknown>> | undefined, kinds: Partial<Record<NutrientKey, unknown>>): { key: NutrientKey; message: string }[] =>
    (Object.keys(kinds) as NutrientKey[]).filter((k) => kinds[k] !== undefined && targets?.[k] === undefined).map((key) => ({ key, message: KIND_MESSAGES.noTarget(key) }));

/** The second body (SNW-113 4.2): numbers and kinds together. */
const targetsWithKinds = z.object({ targets: nutrientTargetsBody, kinds: targetKindsMap }).strict().superRefine((b, ctx) => {
    for (const { key, message } of kindsWithoutTarget(b.targets, b.kinds)) ctx.addIssue({ code: "custom", path: ["kinds", key], message });
});

/**
 * PUT /nutrient-targets takes an older app's plain map or `{ targets, kinds }`, told apart by the
 * `targets` key (never a nutrient key). Picked before parsing, not by `z.union`, which would
 * swallow each shape's own messages into one "isn't one of the options". Both come out as
 * `{ targets, kinds }`, `kinds` null for the plain map.
 */
export const putTargetsBody = z.unknown().transform((body, ctx) => {
    const second = !!body && typeof body === "object" && !Array.isArray(body) && "targets" in body;
    const r = second ? targetsWithKinds.safeParse(body, parseOptions) : nutrientTargetsBody.safeParse(body, parseOptions);
    if (!r.success) {
        for (const i of r.error.issues) ctx.addIssue({ code: "custom", path: i.path, message: i.message });
        return z.NEVER;
    }
    return second ? (r.data as z.output<typeof targetsWithKinds>) : { targets: r.data as z.output<typeof nutrientTargetsBody>, kinds: null };
});

/** An own figure's nutrients per unit: the Main ones, as on a pack label. */
export const ownNutrients = nutrientMap(OWN_NUTRIENT_KEYS, false);
