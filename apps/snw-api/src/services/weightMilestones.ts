// Target weight milestones (SNW-72): a quarter, half and three quarters of the way from where the
// way started to the target, reached on the first day the 7-entry average gets there. Pure.
import type { MilestoneQuarter, WeightMilestones } from "@snack-n-sweat/types";

/** Under this from start to target, a quarter of the way is inside a day's swing (S22). */
export const MIN_MILESTONE_DISTANCE_G = 2_000;

/** Entries, not days, as Progress draws its line. */
const AVERAGE_OF = 7;

const QUARTERS: MilestoneQuarter[] = [1, 2, 3];

/** `entries` oldest first; only those on or after the start's day count. Gaining or losing reads
 *  the same. Once the average passes a quarter it stays reached, whatever the average does next. */
export const milestonesFrom = (
    entries: { day: string; weightG: number }[],
    start: { day: string; weightG: number } | null,
    targetG: number | null,
): WeightMilestones => {
    if (!start || targetG === null) return { start: null, reached: [] };
    const distance = targetG - start.weightG;
    if (Math.abs(distance) < MIN_MILESTONE_DISTANCE_G) return { start, reached: [] };
    const since = entries.filter((e) => e.day >= start.day);
    const reached: WeightMilestones["reached"] = [];
    since.forEach((e, i) => {
        const window = since.slice(Math.max(0, i - AVERAGE_OF + 1), i + 1);
        const avg = Math.round(window.reduce((s, w) => s + w.weightG, 0) / window.length);
        for (const quarter of QUARTERS) {
            if (reached.some((r) => r.quarter === quarter)) continue;
            const mark = start.weightG + (quarter * distance) / 4;
            if (distance < 0 ? avg <= mark : avg >= mark) reached.push({ quarter, day: e.day });
        }
    });
    return { start, reached };
};
