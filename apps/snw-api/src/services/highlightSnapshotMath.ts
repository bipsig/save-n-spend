// The arithmetic behind the highlights (SNW-68, small-features design 3.5): rows read once per
// request turned into facts (runs, months, weeks). Pure, on day keys already cut in the user's
// zone when each entry was saved; no clock inside, `today` is handed in.
import { addDays, dayKeyInZone, isoWeekday } from "../utils/timezone";
import { withinNutrientTarget, withinTarget } from "./dayFacts";

export type MealDay = { day: string; meals: number; kcal: number };
export type CountDay = { day: string; count: number };
export type WaterDay = { day: string; glasses: number };
export type NutrientDayAmount = { day: string; meals: number; amount: number | null };
export type Run = { start: string; end: string; length: number };

/** How far back each read goes (design 3.5). */
export const WINDOW = { mealDays: 400, repeatDays: 14, waterDays: 60, nutrientDays: 60, workoutMonths: 13 } as const;

/** The days the snapshot reads, cut in the account's zone at `now`. */
export const windowsAt = (now: Date, zone: string) => {
    const today = dayKeyInZone(now, zone);
    const [y, m] = today.split("-").map(Number);
    const back = new Date(Date.UTC(y, m - 1 - (WINDOW.workoutMonths - 1), 1)).toISOString().slice(0, 10);
    return {
        today,
        mealsFrom: addDays(today, 1 - WINDOW.mealDays),
        repeatFrom: addDays(today, 1 - WINDOW.repeatDays),
        waterFrom: addDays(today, 1 - WINDOW.waterDays),
        nutrientsFrom: addDays(today, 1 - WINDOW.nutrientDays),
        workoutsFrom: back,
    };
};

/** The biggest bucket at or under `n`; null under the first. */
export const bucketOf = (n: number, buckets: readonly number[]): number | null =>
    buckets.reduce<number | null>((b, x) => (n >= x ? x : b), null);

/** Days in a row in `days`, ending `end`. */
export const runEnding = (days: Set<string>, end: string): Run | null => {
    let length = 0;
    let cursor = end;
    while (days.has(cursor)) { length += 1; cursor = addDays(cursor, -1); }
    return length ? { start: addDays(end, 1 - length), end, length } : null;
};

/** Every unbroken run in a list of days, oldest first. */
export const runsOf = (days: string[]): Run[] => {
    const sorted = [...new Set(days)].sort();
    const runs: Run[] = [];
    for (const day of sorted) {
        const last = runs[runs.length - 1];
        if (last && addDays(last.end, 1) === day) { last.end = day; last.length += 1; }
        else runs.push({ start: day, end: day, length: 1 });
    }
    return runs;
};

/** The run of days with a meal still going (ending today, or yesterday while today has none
 *  yet, the streak pill's rule), and the longest run before it. */
export const loggingRuns = (mealDays: MealDay[], today: string): { current: Run | null; bestEarlier: number } => {
    const runs = runsOf(mealDays.filter((d) => d.meals > 0 && d.day <= today).map((d) => d.day));
    const last = runs[runs.length - 1];
    const current = last && (last.end === today || last.end === addDays(today, -1)) ? last : null;
    const earlier = current ? runs.slice(0, -1) : runs;
    return { current, bestEarlier: earlier.reduce((m, r) => Math.max(m, r.length), 0) };
};

/** Finished days in a row within the daily target by the day rule, ending yesterday. A day with
 *  no meal, or over the target, ends it. */
export const targetRun = (mealDays: MealDay[], today: string, kcalTarget: number | null): Run | null =>
    runEnding(new Set(mealDays.filter((d) => withinTarget({ day: d.day, today, meals: d.meals, eatenKcal: d.kcal, kcalTarget }) === true).map((d) => d.day)), addDays(today, -1));

/** The same for a nutrient's target. */
export const nutrientRun = (days: NutrientDayAmount[], today: string, target: number | null): Run | null =>
    runEnding(new Set(days.filter((d) => withinNutrientTarget({ day: d.day, today, meals: d.meals, amount: d.amount, target }) === true).map((d) => d.day)), addDays(today, -1));

/** Days in a row with the water goal reached, ending today, or yesterday while today's isn't. */
export const waterRun = (waterDays: WaterDay[], today: string, goal: number | null): Run | null => {
    if (goal === null || goal <= 0) return null;
    const reached = new Set(waterDays.filter((d) => d.day <= today && d.glasses >= goal).map((d) => d.day));
    return runEnding(reached, reached.has(today) ? today : addDays(today, -1));
};

/** Workouts per month; a month with none is absent, not 0. */
export const monthCounts = (workoutDays: CountDay[]): Map<string, number> => {
    const out = new Map<string, number>();
    for (const d of workoutDays) if (d.count > 0) out.set(d.day.slice(0, 7), (out.get(d.day.slice(0, 7)) ?? 0) + d.count);
    return out;
};

export const mondayOf = (day: string): string => addDays(day, 1 - isoWeekday(day));

/** Full ISO weeks in a row with the weekly workout goal met, ending last week. */
export const goalWeeks = (workoutDays: CountDay[], today: string, goal: number | null): { start: string; weeks: number } | null => {
    if (goal === null || goal <= 0) return null;
    const perWeek = new Map<string, number>();
    for (const d of workoutDays) perWeek.set(mondayOf(d.day), (perWeek.get(mondayOf(d.day)) ?? 0) + d.count);
    let monday = addDays(mondayOf(today), -7);
    let weeks = 0;
    while ((perWeek.get(monday) ?? 0) >= goal) { weeks += 1; monday = addDays(monday, -7); }
    return weeks ? { start: addDays(monday, 7), weeks } : null;
};

/** "2026-12" → "2026-11"; January → the December before. */
export const previousMonth = (month: string): string => {
    const [y, m] = month.split("-").map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/** Days with a meal in `month`. */
export const daysLoggedIn = (mealDays: MealDay[], month: string): number =>
    mealDays.filter((d) => d.meals > 0 && d.day.startsWith(`${month}-`)).length;

export type RecentMeal = { id: string; signature: string; line: string; eatenAt: number };

/** Meals logged more than once by signature, most times first, then the newest; each with its
 *  newest meal. Signatures of usual meals are left out. */
export const repeatedMeals = (meals: RecentMeal[], usual: Set<string>): { signature: string; times: number; newest: RecentMeal }[] => {
    const by = new Map<string, { signature: string; times: number; newest: RecentMeal }>();
    for (const m of meals) {
        if (!m.signature || usual.has(m.signature)) continue;
        const g = by.get(m.signature);
        if (!g) by.set(m.signature, { signature: m.signature, times: 1, newest: m });
        else { g.times += 1; if (m.eatenAt > g.newest.eatenAt) g.newest = m; }
    }
    return [...by.values()].filter((g) => g.times > 1).sort((a, b) => b.times - a.times || b.newest.eatenAt - a.newest.eatenAt);
};
