// Facts about one day that more than one feature reads (SNW-66, and SNW-68 and SNW-69 after
// it), decided here once so the review, the calendar and the highlights never disagree. Pure.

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

