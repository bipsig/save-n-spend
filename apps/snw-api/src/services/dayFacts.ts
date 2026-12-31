// Facts about one day that more than one feature reads (SNW-66, and SNW-68 and SNW-69 after
// it), decided here once so the review, the calendar and the highlights never disagree. Pure.
import type { TargetKind } from "@snack-n-sweat/types";

/** Whether a finished day was eaten at or under the daily target. Null when there is no target,
 *  no meal that day, or the day isn't over yet (`day >= today`). Today's target counts for every
 *  day: no goal history is kept. */
export const withinTarget = ({ day, today, meals, eatenKcal, kcalTarget }: {
    day: string;
    today: string;
    meals: number;
    eatenKcal: number;
    kcalTarget: number | null;
}): boolean | null => {
    if (kcalTarget === null || meals === 0 || day >= today) return null;
    return eatenKcal <= kcalTarget;
};

/**
 * Whether a day met a nutrient's own target (SNW-113). Null: no target, no meal, a day after
 * today, or not known yet. `amount` is the known sum (undefined when no meal has a figure);
 * `missing` is whether any meal that day lacks it, which can only add. A Reach day counts once
 * its known part is at or over the target, today included; a Limit day only when finished and
 * fully known, as `withinTarget`.
 */
export const metNutrientTarget = ({ day, today, meals, amount, missing, target, kind }: {
    day: string;
    today: string;
    meals: number;
    amount: number | undefined;
    missing: boolean;
    target: number | null;
    kind: TargetKind;
}): boolean | null => {
    if (target === null || meals === 0 || day > today) return null;
    if (kind === "reach") {
        if (amount !== undefined && amount >= target) return true;
        if (day === today || missing || amount === undefined) return null;
        return false;
    }
    if (day === today || missing || amount === undefined) return null;
    return amount <= target;
};

