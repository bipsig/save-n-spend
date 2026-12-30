import type { WeekReview, WeekState } from "@snack-n-sweat/types";
import { addDays, daysBetween } from "../utils/timezone";

// The weekly review's rules (SNW-66, decisions W6 to W9), pure so each case is tested without a
// database. Weeks are plain calendar arithmetic on day keys already cut in the user's zone.

export type WeekDay = { day: string; meals: number; eatenKcal: number; workouts: number; weightG: number | null };

/** A week can be reviewed once its Sunday is over in the user's zone. */
export const weekIsOver = (start: string, today: string): boolean => addDays(start, 6) < today;

const logged = (d: WeekDay): boolean => d.meals > 0 || d.workouts > 0 || d.weightG !== null;

/** `empty` with nothing logged; `first` when the account was made inside the week and nothing
 *  in it comes from before that day (a restore can bring older entries, which count as usual). */
export const weekState = (days: WeekDay[], createdDay: string): WeekState => {
    if (!days.some(logged)) return "empty";
    const start = days[0].day;
    const inside = createdDay > start && createdDay <= days[days.length - 1].day;
    return inside && !days.some((d) => d.day < createdDay && logged(d)) ? "first" : "full";
};

/** The first day the review counts. */
export const firstDay = (start: string, state: WeekState, createdDay: string): string => (state === "first" ? createdDay : start);

/** Average over the days with a meal: a day with none is missing, not 0 kcal (W6). */
export const average = (days: WeekDay[]): WeekReview["food"] => {
    const withMeal = days.filter((d) => d.meals > 0);
    const sum = withMeal.reduce((s, d) => s + d.eatenKcal, 0);
    return {
        loggedDays: withMeal.length,
        countedDays: days.length,
        avgKcal: withMeal.length ? Math.round(sum / withMeal.length) : null,
        days: days.map((d) => ({ day: d.day, kcal: d.meals > 0 ? d.eatenKcal : null })),
    };
};

/** How far back the previous weigh-in is looked for. */
export const PREVIOUS_WEIGH_IN_DAYS = 28;

/** The week's last weigh-in against the last one before the week (W8): with one weigh-in on
 *  Sundays, first against last inside the week would always read "No change". */
export const weightChange = (
    inWeek: { day: string; weightG: number }[],
    previous: { day: string; weightG: number } | null,
    anyBefore: boolean,
    start: string,
): WeekReview["weight"] => {
    const sorted = [...inWeek].sort((a, b) => a.day.localeCompare(b.day));
    const last = sorted[sorted.length - 1] ?? null;
    const prev = previous && daysBetween(previous.day, start) <= PREVIOUS_WEIGH_IN_DAYS && previous.day < start ? previous : null;
    return {
        weighIns: inWeek.length,
        lastG: last?.weightG ?? null,
        lastDay: last?.day ?? null,
        previousG: prev?.weightG ?? null,
        previousDay: prev?.day ?? null,
        changeG: last && prev ? last.weightG - prev.weightG : null,
        firstEver: !!last && !anyBefore,
    };
};
