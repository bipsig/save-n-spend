// The highlight rules (SNW-68, small-features design 3.2). Each is a pure function from the
// snapshot to one highlight or null, total over missing data, with no clock inside. A title is a
// template: every figure travels in `figures` and is filled on the phone, so privacy mode masks
// it; no template holds a digit. Facts about the person's own entries only: no rule names a day
// that missed the person's own target, and none advises.
import { createHash } from "crypto";
import type { ExerciseMeasure, FigureKind, Highlight, HighlightRule, HighlightsReply, MilestoneQuarter, TargetKind, WeightMilestones } from "@snack-n-sweat/types";
import { addDays, daysBetween } from "../utils/timezone";
import {
    bucketOf, daysLoggedIn, goalWeeks, loggingRuns, monthCounts, nutrientRun, previousMonth, repeatedMeals, targetRun, waterRun,
    type CountDay, type ExerciseBest, type MealDay, type NutrientDayAmount, type RecentMeal, type WaterDay,
} from "./highlightSnapshotMath";

export interface HighlightSnapshot {
    today: string;
    /** The first day with history (the calendar's `since`). */
    since: string;
    goals: { kcalTarget: number | null; workoutsPerWeek: number | null; waterGlasses: number | null };
    /** Days with a meal, oldest first, over the last 400 days. */
    mealDays: MealDay[];
    /** Workouts per day over the last 13 months. */
    workoutDays: CountDay[];
    waterDays: WaterDay[];
    milestones: WeightMilestones | null;
    /** The last 14 days' meals. */
    recentMeals: RecentMeal[];
    usual: { count: number; signatures: string[] };
    /** Records set in the last 7 days, newest first (`exerciseBests`). */
    exerciseBests: ExerciseBest[];
    /** Protein and fibre, only when a target is set: today's number and kind, and the last 60 days with a meal. */
    nutrients: { key: "prot" | "fib"; target: number; kind: TargetKind; days: NutrientDayAmount[] }[];
}

/** Every sentence a highlight can carry. `{name}` and `{month}` are words, put in by the server. */
export const COPY = {
    milestone: {
        1: "A quarter of the way to your target weight",
        2: "Half of the way to your target weight",
        3: "Three quarters of the way to your target weight",
    } as Record<MilestoneQuarter, string>,
    workoutsMonthBest: "Your most workouts in a month: {count}",
    loggingBest: "Your longest run of logging yet: {days} days",
    targetRun: "{days} days in a row within your daily target",
    targetNote: "Counted against your current daily target.",
    waterRun: "Water goal reached {days} days in a row",
    workoutWeeks: "Workout goal met {weeks} weeks in a row",
    proteinRun: {
        reach: "Protein target reached {days} days in a row",
        limit: "Within your protein limit {days} days in a row",
    } as Record<TargetKind, string>,
    proteinNote: {
        reach: "Counted against your current protein target.",
        limit: "Counted against your current protein limit.",
    } as Record<TargetKind, string>,
    fibreRun: {
        reach: "Fibre target reached {days} days in a row",
        limit: "Within your fibre limit {days} days in a row",
    } as Record<TargetKind, string>,
    fibreNote: {
        reach: "Counted against your current fibre target.",
        limit: "Counted against your current fibre limit.",
    } as Record<TargetKind, string>,
    repeatMeal: "{name}, {times} times in two weeks",
    repeatNote: "Save it as a usual meal to add it in one tap.",
    repeatAction: "Save as a usual meal",
    monthLogged: "You logged meals on {days} days in {month}",
    exerciseBest: {
        weight: "Heaviest {name} yet: {lift}",
        reps: "Most reps of {name} in one set yet: {reps}",
        time: "Longest {name} session yet: {seconds}",
    } as Record<ExerciseMeasure, string>,
} as const;

/** The token, and its figure's kind, an exercise_best title carries per measure. */
const BEST_FIGURE: Record<ExerciseMeasure, FigureKind> = { weight: "lift", reps: "reps", time: "seconds" };

export const RANK: Record<HighlightRule, number> = {
    weight_milestone: 100,
    workouts_month_best: 80,
    logging_best: 80,
    exercise_best: 70,
    target_run: 60,
    water_run: 60,
    workout_weeks: 60,
    protein_run: 60,
    fibre_run: 60,
    repeat_meal: 40,
    month_logged: 20,
};

export const RUN_BUCKETS = [3, 5, 7, 10, 14, 21, 30] as const;
export const LOGGING_BUCKETS = [7, 14, 21, 30, 60, 100, 200, 365] as const;
export const WEEK_BUCKETS = [2, 3, 4, 6, 8, 12] as const;

/** Floors (design 3.2, 3.6). */
export const FLOOR = {
    monthBest: 4, monthBestEarlierMonths: 2, repeatTimes: 4, monthLoggedDays: 10, monthLoggedUntilDay: 5,
    warmingDays: 7, warmingMealDays: 5, milestoneDays: 7, nameChars: 40, usualMealsCap: 30, usualNameChars: 60,
} as const;

/** A highlight, and the bucket ties are broken on. */
type Fired = { highlight: Highlight; bucket: number };

const figure = (kind: FigureKind, value: number) => ({ kind, value });

const make = (ruleId: HighlightRule, key: string, bucket: number, title: string, figures: Highlight["figures"], extra: Partial<Pick<Highlight, "body" | "route" | "action">> = {}): Fired => ({
    highlight: { ruleId, key, rank: RANK[ruleId], title, body: extra.body ?? null, figures, route: extra.route ?? null, action: extra.action ?? null },
    bucket,
});

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Typed words put into a template: braces go, so a name can never read as a token. */
const words = (s: string): string => s.replace(/[{}]/g, "").trim();

const cut = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

const weightMilestone = (s: HighlightSnapshot): Fired | null => {
    const m = s.milestones;
    if (!m?.start || !m.reached.length) return null;
    const r = m.reached.reduce((a, b) => (b.quarter > a.quarter ? b : a));
    if (r.day > s.today || r.day < addDays(s.today, 1 - FLOOR.milestoneDays)) return null;
    return make("weight_milestone", `weight_milestone:${m.start.day}:${r.quarter}`, r.quarter, COPY.milestone[r.quarter], {}, { route: "/progress?view=weight" });
};

const workoutsMonthBest = (s: HighlightSnapshot): Fired | null => {
    const counts = monthCounts(s.workoutDays);
    const month = s.today.slice(0, 7);
    const now = counts.get(month) ?? 0;
    const earlier = [...counts].filter(([k]) => k < month).map(([, n]) => n);
    if (now < FLOOR.monthBest || earlier.length < FLOOR.monthBestEarlierMonths || now <= Math.max(...earlier)) return null;
    return make("workouts_month_best", `workouts_month_best:${month}`, now, COPY.workoutsMonthBest, { count: figure("count", now) }, { route: "/progress?view=days" });
};

const loggingBest = (s: HighlightSnapshot): Fired | null => {
    const { current, bestEarlier } = loggingRuns(s.mealDays, s.today);
    const bucket = current ? bucketOf(current.length, LOGGING_BUCKETS) : null;
    // A record needs a record to beat: an earlier run of the floor's length.
    if (!current || bucket === null || bestEarlier < LOGGING_BUCKETS[0] || current.length <= bestEarlier) return null;
    return make("logging_best", `logging_best:${bucket}`, bucket, COPY.loggingBest, { days: figure("days", current.length) }, { route: "/progress?view=days" });
};

const dayTargetRun = (s: HighlightSnapshot): Fired | null => {
    const run = targetRun(s.mealDays, s.today, s.goals.kcalTarget);
    const bucket = run ? bucketOf(run.length, RUN_BUCKETS) : null;
    if (!run || bucket === null) return null;
    return make("target_run", `target_run:${run.start}:${bucket}`, bucket, COPY.targetRun, { days: figure("days", run.length) }, { body: COPY.targetNote, route: "/progress?view=days" });
};

const waterGoalRun = (s: HighlightSnapshot): Fired | null => {
    const run = waterRun(s.waterDays, s.today, s.goals.waterGlasses);
    const bucket = run ? bucketOf(run.length, RUN_BUCKETS) : null;
    if (!run || bucket === null) return null;
    return make("water_run", `water_run:${run.start}:${bucket}`, bucket, COPY.waterRun, { days: figure("days", run.length) });
};

const workoutWeeks = (s: HighlightSnapshot): Fired | null => {
    const run = goalWeeks(s.workoutDays, s.today, s.goals.workoutsPerWeek);
    const bucket = run ? bucketOf(run.weeks, WEEK_BUCKETS) : null;
    if (!run || bucket === null) return null;
    return make("workout_weeks", `workout_weeks:${run.start}:${bucket}`, bucket, COPY.workoutWeeks, { weeks: figure("weeks", run.weeks) }, { route: "/progress?view=days" });
};

const repeatMeal = (s: HighlightSnapshot): Fired | null => {
    if (s.usual.count >= FLOOR.usualMealsCap) return null;
    const top = repeatedMeals(s.recentMeals.filter((m) => m.signature), new Set(s.usual.signatures))[0];
    const line = top ? words(top.newest.line) : "";
    if (!top || top.times < FLOOR.repeatTimes || !line) return null;
    const hash = createHash("sha1").update(top.signature).digest("hex").slice(0, 12);
    return make("repeat_meal", `repeat_meal:${hash}`, top.times, COPY.repeatMeal.replace("{name}", cut(line, FLOOR.nameChars)), { times: figure("times", top.times) }, {
        body: COPY.repeatNote,
        action: { label: COPY.repeatAction, kind: "saveUsual", mealId: top.newest.id, name: cut(line, FLOOR.usualNameChars) },
    });
};

const monthLogged = (s: HighlightSnapshot): Fired | null => {
    if (Number(s.today.slice(8, 10)) > FLOOR.monthLoggedUntilDay) return null;
    const last = previousMonth(s.today.slice(0, 7));
    const days = daysLoggedIn(s.mealDays, last);
    if (days < FLOOR.monthLoggedDays) return null;
    const name = MONTHS[Number(last.slice(5, 7)) - 1];
    return make("month_logged", `month_logged:${last}`, days, COPY.monthLogged.replace("{month}", name), { days: figure("days", days) }, { route: `/progress?view=days&month=${last}` });
};

/** SNW-120 16.1, E24: only the newest record, so exercises never take both of Today's places. */
const exerciseBest = (s: HighlightSnapshot): Fired | null => {
    const b = s.exerciseBests[0];
    const name = b ? cut(words(b.name).toLowerCase(), FLOOR.nameChars) : "";
    if (!b || !name) return null;
    const kind = BEST_FIGURE[b.measure];
    return make("exercise_best", `exercise_best:${b.key}:${b.value}`, b.value, COPY.exerciseBest[b.measure].replace("{name}", () => name), { [kind]: figure(kind, b.value) }, {
        route: `/progress?view=exercises&key=${encodeURIComponent(b.key)}`,
    });
};

const NUTRIENT_RULE = {
    prot: { ruleId: "protein_run", title: COPY.proteinRun, body: COPY.proteinNote },
    fib: { ruleId: "fibre_run", title: COPY.fibreRun, body: COPY.fibreNote },
} as const;

/**
 * SNW-113 3.2: days in a row meeting the person's own protein or fibre target, worded for its
 * kind, which is in the key so a dismissal never hides the other kind's note after a flip. Both
 * are sent, ordered as every rule is (rank, bigger bucket, then protein before fibre by key); the
 * phone keeps at most one on Today (Sagnik's ruling on review S3).
 */
const nutrientRunOf = (key: "prot" | "fib") => (s: HighlightSnapshot): Fired | null => {
    const n = s.nutrients.find((x) => x.key === key);
    const run = n ? nutrientRun(n.days, s.today, n.target, n.kind) : null;
    const bucket = run ? bucketOf(run.length, RUN_BUCKETS) : null;
    if (!n || !run || bucket === null) return null;
    const r = NUTRIENT_RULE[key];
    return make(r.ruleId, `${r.ruleId}:${n.kind}:${run.start}:${bucket}`, bucket, r.title[n.kind], { days: figure("days", run.length) }, {
        body: r.body[n.kind],
        route: `/progress?view=nutrients&key=${key}`,
    });
};

const RULES: ((s: HighlightSnapshot) => Fired | null)[] = [
    weightMilestone, workoutsMonthBest, loggingBest, exerciseBest, dayTargetRun, waterGoalRun, workoutWeeks, nutrientRunOf("prot"), nutrientRunOf("fib"), repeatMeal, monthLogged,
];

/** The account's first 7 days, or fewer than 5 days with a meal (design 3.6). */
export const isWarmingUp = (s: Pick<HighlightSnapshot, "today" | "since" | "mealDays">): boolean =>
    daysBetween(s.since, s.today) < FLOOR.warmingDays || s.mealDays.filter((d) => d.meals > 0).length < FLOOR.warmingMealDays;

/** Every highlight that fired, ranked: rank, then the bigger bucket, then the newer key. The phone
 *  shows the first two not dismissed. */
export const highlightsFrom = (s: HighlightSnapshot): HighlightsReply => {
    if (isWarmingUp(s)) return { date: s.today, highlights: [], warmingUp: true };
    const fired = RULES.flatMap((rule) => rule(s) ?? []);
    fired.sort((a, b) => b.highlight.rank - a.highlight.rank || b.bucket - a.bucket || b.highlight.key.localeCompare(a.highlight.key));
    return { date: s.today, highlights: fired.map((f) => f.highlight), warmingUp: false };
};
