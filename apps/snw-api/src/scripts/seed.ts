// Dev seed: one made-up Snack n Sweat user with two weeks of meals, workouts, weights and water,
// and three months of gym sessions with exercises and sets (SNW-120 19.5), for Progress.
// Run from apps/snw-api:
//   npm run seed              prints what it would do (the default)
//   npm run seed -- --write   writes it
//   npm run seed -- --write --email=check-a@example.test   seeds that account instead of demo
// User: demo@snack-n-sweat.test (or the --email one) / demo-pass-1234
//
// Refuses a production database, like Save n Spend's seed, and goes through the same name guard
// as the server (only snack-n-sweat-dev or snack-n-sweat-test-*). Replaces only the seeded user:
// its old data is erased first, nobody else's is touched.
import "../config/env";
import bcrypt from "bcryptjs";
import { closeSnwDB, connectSnwDB, resolveSnwDbName } from "../config/db";
import { snwSaltRounds } from "../config/env";
import { CURRENT_NOTICE_VERSION } from "../constants";
import type { ExerciseSet } from "@snack-n-sweat/types";
import { libraryExercise } from "../data/exercises";
import { normalizeName } from "../data/findFood";
import ConsentLog from "../models/ConsentLog";
import Day from "../models/Day";
import Meal from "../models/Meal";
import MyExercise from "../models/MyExercise";
import User from "../models/User";
import Weight from "../models/Weight";
import Workout from "../models/Workout";
import { activityFor, burnedKcal, variantFor } from "../services/activities";
import { eraseUser } from "../services/eraseService";
import { addDays, dayKeyInZone } from "../utils/timezone";

export const DEMO_EMAIL = "demo@snack-n-sweat.test";
const DEMO_PASSWORD = "demo-pass-1234";
const ZONE = "Asia/Kolkata";
const REFUSAL = "Refusing to seed: resolves to a production database.";
/** Another account the seed may write, so a check can seed its own: made-up addresses only. */
const SEED_EMAIL = /^[a-z0-9][a-z0-9.+-]{0,40}@example\.test$/;
export const SEED_OWN = { key: "m:seedarcher", name: "Archer push-up", measure: "reps" as const, bodyweight: true };

/** Why the seed must not run here, or null. */
export const seedRefusal = (env: NodeJS.ProcessEnv = process.env): string | null =>
    env.NODE_ENV === "production" || resolveSnwDbName(env).includes("prod") ? REFUSAL : null;

const item = (name: string, unit: string, grams: number, kcal: number, source: "usda" | "recipe" = "usda") =>
    ({ name, foodId: source === "recipe" ? `recipe:${name.replace(/ /g, "-")}` : `fdc:${100 + name.length}`, source, qty: 1, unit, grams, kcal });

const MENU = {
    breakfast: [[item("poha", "plate", 180, 290, "recipe"), item("chai", "cup", 150, 90)], [item("idli", "piece", 120, 160), item("coconut chutney", "katori", 60, 110, "recipe")]],
    lunch: [[item("roti", "piece", 80, 240), item("dal", "katori", 150, 180), item("rice", "plate", 150, 200)], [item("rajma", "katori", 150, 210, "recipe"), item("rice", "plate", 150, 200)]],
    dinner: [[item("roti", "piece", 80, 240), item("paneer butter masala", "katori", 150, 360, "recipe")], [item("khichdi", "bowl", 250, 300, "recipe")]],
} as const;

/** What the seed writes, as plain data. Deterministic for a given `today`. */
export const demoPlan = (today: string) => {
    const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
    const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);
    const meals = days.flatMap((day, i) => (["breakfast", "lunch", "dinner"] as const).map((slot) => {
        const items = MENU[slot][i % 2].map((x) => ({ ...x }));
        return { day, eatenAt: at(day, slot === "breakfast" ? "08:30" : slot === "lunch" ? "13:15" : "20:30"), slot, text: items.map((x) => x.name).join(" and "), parser: "picker" as const, items, kcal: items.reduce((s, x) => s + x.kcal, 0), clientId: `seed-${day}-${slot}` };
    }));
    const weights = days.filter((_, i) => i % 3 === 0).map((day, i) => ({ day, weightG: 72_000 - i * 150, at: at(day, "07:30") }));
    const workouts = days.filter((_, i) => i % 2 === 1).map((day, i) => {
        const kind = i % 3 === 0 ? "sport" as const : i % 3 === 1 ? "walk" as const : "gym" as const;
        return { day, at: at(day, "18:30"), kind, sport: kind === "sport" ? "badminton" as const : null, minutes: kind === "walk" ? 30 : 45, effort: "moderate" as const, clientId: `seed-${day}-workout` };
    });
    const water = days.map((day, i) => ({ day, waterGlasses: 4 + (i % 5) }));
    // Three months of gym before today: push on Mondays, legs and back on Thursdays, 20 minutes of
    // bodyweight work at home on Saturdays. Weights creep up, so Progress has a shape to draw.
    const gym = Array.from({ length: 91 }, (_, i) => addDays(today, i - 91)).flatMap((day) => {
        const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
        return weekday === 1 || weekday === 4 || weekday === 6 ? [{ day, weekday }] : [];
    });
    const session = gym.map(({ day, weekday }, n) => {
        const kg = (x: number) => Math.round(x * 1000);
        const sets = (...list: ExerciseSet[]) => list;
        const entry = (key: string, list: ExerciseSet[]) => {
            const lib = libraryExercise(key);
            if (!lib) throw new Error(`seed: ${key} is not in the exercise list`);
            return { key, name: lib.name, measure: lib.measure, bodyweight: lib.bodyweight, sets: list };
        };
        const step = Math.floor(n / 6);
        const exercises = weekday === 1
            ? [
                entry("bench_press", sets({ reps: 12, weightG: kg(40) }, { reps: 10, weightG: kg(45) }, { reps: 8, weightG: kg(Math.min(52.5, 45 + 2.5 * step)) })),
                entry("push_up", sets({ reps: 15 + step * 3 }, { reps: 12 + step * 2 }, ...(n > 12 ? [{ reps: 10, weightG: kg(10) }] : []))),
                entry("plank", sets({ seconds: 60 + n * 3 }, { seconds: 45 })),
            ]
            : weekday === 4
                ? [
                    entry("back_squat", sets({ reps: 8, weightG: kg(60) }, { reps: 6, weightG: kg(62.5 + 2.5 * step) }, { reps: 5, weightG: kg(65 + 2.5 * step) })),
                    entry("lat_pulldown", sets({ reps: 10, weightG: kg(40) }, { reps: 10, weightG: kg(40 + 2.5 * step) })),
                    ...(n > 20 ? [{ ...SEED_OWN, sets: sets({ reps: 4 + Math.floor((n - 20) / 3) }, { reps: 4 }) }] : []),
                ]
                : [
                    entry("push_up", sets({ reps: 18 + step * 2 }, { reps: 15 + step }, { reps: 12 + step })),
                    entry("plank", sets({ seconds: 50 + n * 2 })),
                ];
        const home = weekday === 6;
        return { day, at: at(day, home ? "08:00" : "19:10"), kind: "gym" as const, sport: null, minutes: home ? 20 : 50, effort: home ? "easy" as const : "moderate" as const, clientId: `seed-${day}-gym`, exercises };
    });
    // A weight every two weeks before the last fortnight's, so those sessions have an estimate.
    const earlier = Array.from({ length: 6 }, (_, i) => addDays(today, -91 + i * 14)).map((day, i) => ({ day, weightG: 73_500 - i * 200, at: at(day, "07:30") }));
    return { meals, weights: [...earlier, ...weights], workouts: [...workouts, ...session], water };
};

export const runSeed = async ({ write, email = DEMO_EMAIL, log = console.log }: { write: boolean; email?: string; log?: (s: string) => void }): Promise<{ meals: number; workouts: number; weights: number; days: number } | null> => {
    const refusal = seedRefusal();
    if (refusal) { log(refusal); return null; }
    if (email !== DEMO_EMAIL && !SEED_EMAIL.test(email)) { log("Refusing to seed: only the demo account or a made-up @example.test one."); return null; }
    log(`Database: ${resolveSnwDbName()}`);
    const plan = demoPlan(dayKeyInZone(new Date(), ZONE));
    const counts = { meals: plan.meals.length, workouts: plan.workouts.length, weights: plan.weights.length, days: plan.water.length };
    log(`${write ? "Writing" : "Would write (dry run; pass --write)"}: ${email}, ${counts.meals} meals, ${counts.workouts} workouts, ${counts.weights} weights, ${counts.days} days of water`);
    if (!write) return counts;

    const old = await User.findOne({ email }).select("_id").lean();
    if (old) await eraseUser(old._id);
    const now = new Date();
    const user = await User.create({
        email, password: await bcrypt.hash(DEMO_PASSWORD, snwSaltRounds()), name: "Demo", timeZone: ZONE,
        consent: { givenAt: now, noticeVersion: CURRENT_NOTICE_VERSION, adult: true },
        goals: { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 },
    });
    const userId = user._id;
    await ConsentLog.create({ userId, action: "given", noticeVersion: CURRENT_NOTICE_VERSION, at: now });
    await Meal.insertMany(plan.meals.map((m) => ({ ...m, userId })));
    await Weight.insertMany(plan.weights.map((w) => ({ ...w, userId })));
    await Day.insertMany(plan.water.map((d) => ({ ...d, userId })));
    await MyExercise.create({ userId, key: SEED_OWN.key, name: SEED_OWN.name, nameKey: normalizeName(SEED_OWN.name), measure: SEED_OWN.measure, bodyweight: SEED_OWN.bodyweight });
    await Workout.insertMany(plan.workouts.map((w) => {
        const a = activityFor(w.kind, w.sport, w.effort, variantFor(w.kind, "exercises" in w ? w.exercises : undefined));
        const weight = [...plan.weights].reverse().find((x) => x.day <= w.day) ?? null;
        return {
            ...w, userId, note: null, activityCode: a?.code ?? null, met10: a?.met10 ?? null,
            weightGUsed: weight?.weightG ?? null, weightDayUsed: weight?.day ?? null,
            kcalBurned: a && weight ? burnedKcal(a.met10, weight.weightG, w.minutes) : null,
        };
    }));
    log("Done");
    return counts;
};

if (require.main === module) {
    const write = process.argv.includes("--write");
    const email = process.argv.find((a) => a.startsWith("--email="))?.slice("--email=".length);
    (async () => {
        if (seedRefusal()) { console.log(seedRefusal()); process.exit(1); }
        if (write) await connectSnwDB();
        const done = await runSeed({ write, email });
        if (write) await closeSnwDB();
        process.exit(done ? 0 : 1);
    })().catch((err) => { console.error((err as Error).message); process.exit(1); });
}
