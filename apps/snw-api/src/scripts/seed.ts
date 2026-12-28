// Dev seed: one made-up Snack n Sweat user with two weeks of meals, workouts, weights and water.
// Run from apps/snw-api:
//   npm run seed              prints what it would do (the default)
//   npm run seed -- --write   writes it
// User: demo@snack-n-sweat.test / demo-pass-1234
//
// Refuses a production database, like Save n Spend's seed, and goes through the same name guard
// as the server (only snack-n-sweat-dev or snack-n-sweat-test-*). Replaces only the demo user:
// its old data is erased first, nobody else's is touched.
import "../config/env";
import bcrypt from "bcryptjs";
import { closeSnwDB, connectSnwDB, resolveSnwDbName } from "../config/db";
import { snwSaltRounds } from "../config/env";
import { CURRENT_NOTICE_VERSION } from "../constants";
import ConsentLog from "../models/ConsentLog";
import Day from "../models/Day";
import Meal from "../models/Meal";
import User from "../models/User";
import Weight from "../models/Weight";
import Workout from "../models/Workout";
import { activityFor, burnedKcal } from "../services/activities";
import { eraseUser } from "../services/eraseService";
import { addDays, dayKeyInZone } from "../utils/timezone";

export const DEMO_EMAIL = "demo@snack-n-sweat.test";
const DEMO_PASSWORD = "demo-pass-1234";
const ZONE = "Asia/Kolkata";
const REFUSAL = "Refusing to seed: resolves to a production database.";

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
    return { meals, weights, workouts, water };
};

export const runSeed = async ({ write, log = console.log }: { write: boolean; log?: (s: string) => void }): Promise<{ meals: number; workouts: number; weights: number; days: number } | null> => {
    const refusal = seedRefusal();
    if (refusal) { log(refusal); return null; }
    log(`Database: ${resolveSnwDbName()}`);
    const plan = demoPlan(dayKeyInZone(new Date(), ZONE));
    const counts = { meals: plan.meals.length, workouts: plan.workouts.length, weights: plan.weights.length, days: plan.water.length };
    log(`${write ? "Writing" : "Would write (dry run; pass --write)"}: ${DEMO_EMAIL}, ${counts.meals} meals, ${counts.workouts} workouts, ${counts.weights} weights, ${counts.days} days of water`);
    if (!write) return counts;

    const old = await User.findOne({ email: DEMO_EMAIL }).select("_id").lean();
    if (old) await eraseUser(old._id);
    const now = new Date();
    const user = await User.create({
        email: DEMO_EMAIL, password: await bcrypt.hash(DEMO_PASSWORD, snwSaltRounds()), name: "Demo", timeZone: ZONE,
        consent: { givenAt: now, noticeVersion: CURRENT_NOTICE_VERSION, adult: true },
        goals: { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 },
    });
    const userId = user._id;
    await ConsentLog.create({ userId, action: "given", noticeVersion: CURRENT_NOTICE_VERSION, at: now });
    await Meal.insertMany(plan.meals.map((m) => ({ ...m, userId })));
    await Weight.insertMany(plan.weights.map((w) => ({ ...w, userId })));
    await Day.insertMany(plan.water.map((d) => ({ ...d, userId })));
    await Workout.insertMany(plan.workouts.map((w) => {
        const a = activityFor(w.kind, w.sport, w.effort);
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
    (async () => {
        if (seedRefusal()) { console.log(seedRefusal()); process.exit(1); }
        if (write) await connectSnwDB();
        const done = await runSeed({ write });
        if (write) await closeSnwDB();
        process.exit(done ? 0 : 1);
    })().catch((err) => { console.error((err as Error).message); process.exit(1); });
}
