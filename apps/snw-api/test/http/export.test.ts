import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { useTestApi } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { csvCell } from "../../src/services/exportService";
import { libraryExercise } from "../../src/data/exercises";
import { DEMO_EMAIL, SEED_OWN, demoPlan, runSeed, seedRefusal } from "../../src/scripts/seed";

const api = useTestApi();
const cid = () => `x-${randomBytes(6).toString("hex")}`;
const roti = { name: "roti", foodId: "fdc:100", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 240 };

describe("export", () => {
    it("writes every collection of the user as JSON, without ids, hashes or anyone else's data", async () => {
        const u = await api.user("export");
        const other = await api.user("export-other");
        await u.send("PUT", "/goals", { kcalTarget: 2000, workoutsPerWeek: 3, targetWeightG: null, waterGlasses: 8 });
        await u.send("PUT", "/weights/2026-12-20", { weightG: 70_000 });
        await u.send("PUT", "/water/2026-12-20", { glasses: 6 });
        const meal = (await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", text: "two rotis", parser: "rules", items: [roti] })).json.data.meal;
        await u.send("POST", "/usual-meals", { fromMealId: meal._id });
        await u.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 270 });
        await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-20T12:00:00Z", kind: "walk", minutes: 30, effort: "easy" });
        await other.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", text: "someone else", parser: "rules", items: [roti] });
        await u.send("POST", "/feedback", { kind: "idea", title: "Show protein", context: { model: "iPhone 17" } });
        await other.send("POST", "/feedback", { kind: "idea", title: "someone else's idea" });

        const r = await u.send("GET", "/export");
        assert.equal(r.status, 200);
        assert.match(r.headers.get("content-type") ?? "", /application\/json/);
        assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="snack-n-sweat-\d{4}-\d{2}-\d{2}\.json"$/);
        assert.equal(r.headers.get("cache-control"), "no-store");
        const f = r.json;
        // Batch 4 put `app` and `version` in front; every 0.1.x field is still there, in its order,
        // so a reader of the old file reads this one.
        assert.deepEqual(Object.keys(f), ["app", "version", "exportedAt", "user", "targetStart", "meals", "usualMeals", "myFoods", "workouts", "myExercises", "routines", "weights", "water", "reports", "consentLog", "nutrients", "nutrientsNote"]);
        assert.deepEqual([f.app, f.version], ["snack-n-sweat", 1]);
        assert.equal(f.user.email, u.email);
        assert.deepEqual([f.meals.length, f.usualMeals.length, f.myFoods.length, f.workouts.length, f.weights.length, f.water.length], [1, 1, 1, 1, 1, 1]);
        assert.equal(f.meals[0].text, "two rotis");
        assert.equal(f.workouts[0].activityCode, "17170");
        assert.deepEqual(f.consentLog.map((l: { action: string }) => l.action), ["given"]);
        // Ruling Q8: the user's own reports, in their words, without the Ref, ticket or device details.
        assert.deepEqual(f.reports.map((x: Record<string, unknown>) => ({ ...x, sentAt: typeof x.sentAt })), [
            { kind: "idea", title: "Show protein", body: "", status: "received", fixedIn: null, reply: null, sentAt: "string", repliedAt: null },
        ]);
        assert.doesNotMatch(r.text, /"_id"|"userId"|"password"|"\$2[aby]\$|tokenHash|someone else|iPhone|"ref"|"ticket"/);
    });

    it("writes meals, workouts and weights as CSV, with formulas defused", async () => {
        const u = await api.user("csv");
        await u.send("PUT", "/weights/2026-12-20", { weightG: 70_500 });
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", text: "=HYPERLINK(\"x\")", parser: "rules", items: [roti, { ...roti, name: "dal, tadka" }] });
        await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-20T12:00:00Z", kind: "sport", sport: "badminton", minutes: 45, effort: "easy", note: "+1 game" });
        const r = await u.send("GET", "/export?format=csv");
        assert.equal(r.status, 200);
        assert.match(r.headers.get("content-type") ?? "", /text\/csv/);
        const lines = r.text.split("\n");
        assert.equal(lines[0], "Meals");
        assert.equal(lines.filter((l) => l.startsWith("2026-12-20,")).length, 4, "two item rows, one workout, one weight");
        assert.ok(r.text.includes(`"'=HYPERLINK(""x"")"`), "a formula is quoted and defused");
        assert.ok(r.text.includes(`"dal, tadka"`));
        assert.ok(r.text.includes("'+1 game"));
        assert.ok(r.text.includes("\nWeights\nday,weight_kg\n2026-12-20,70.5\n"));
        assert.ok(r.text.includes("15030,5.5,70.5,290"));
        assert.equal((await u.send("GET", "/export?format=xml")).status, 400);
        assert.equal((await api.send("GET", "/export")).status, 401);
    });

    it("allows 10 exports an hour per user", async () => {
        const u = await api.user("export-limit");
        let last;
        for (let i = 0; i < 11; i += 1) last = await u.send("GET", "/export?format=csv");
        assert.deepEqual([last!.status, last!.json.code, last!.json.message], [429, "rate_limited", "Too many exports. Try again in an hour"]);
        resetUserLimits(u.id);
    });

    it("defuses each formula lead character in a cell", () => {
        assert.deepEqual(["=1+1", "+91", "-2", "@x", "plain", "a,b", 'say "hi"'].map(csvCell), ["'=1+1", "'+91", "'-2", "'@x", "plain", '"a,b"', '"say ""hi"""']);
        assert.equal(csvCell(-2), "-2", "a number stays a number");
        assert.equal(csvCell(null), "");
    });
});

describe("seed", () => {
    it("refuses production, by NODE_ENV or by name", () => {
        assert.equal(seedRefusal({ NODE_ENV: "production" }), "Refusing to seed: resolves to a production database.");
        assert.equal(seedRefusal({ SNW_DB_NAME: "snack-n-sweat-prod" }), "Refusing to seed: resolves to a production database.");
        assert.equal(seedRefusal({ NODE_ENV: "development" }), null);
    });

    it("prints only on a dry run, and replaces only the demo user when writing", async () => {
        const bystander = await api.user("seed-bystander");
        const lines: string[] = [];
        const dry = await runSeed({ write: false, log: (s) => lines.push(s) });
        assert.ok(dry && dry.meals === 42);
        assert.match(lines[0], /^Database: snack-n-sweat-test-/);
        assert.equal(await api.db().collection("snw_users").countDocuments({ email: DEMO_EMAIL }), 0, "a dry run writes nothing");
        await runSeed({ write: true, log: () => undefined });
        await runSeed({ write: true, log: () => undefined });
        const demo = await api.db().collection("snw_users").findOne({ email: DEMO_EMAIL });
        assert.ok(demo);
        assert.equal(await api.db().collection("snw_users").countDocuments({ email: DEMO_EMAIL }), 1);
        assert.equal(await api.db().collection("snw_meals").countDocuments({ userId: demo._id }), 42, "a second run replaces, not adds");
        assert.ok(await api.db().collection("snw_workouts").countDocuments({ userId: demo._id, kcalBurned: { $ne: null } }) > 0);
        assert.equal((await bystander.send("GET", "/me")).status, 200, "another user is untouched");
        const login = await api.send("POST", "/auth/login", { email: DEMO_EMAIL, password: "demo-pass-1234" });
        assert.equal(login.status, 200);
        api.resetLimits();
    });

    it("plans three months of gym sessions with exercises from the list, the weights creeping up (SNW-120 19.5)", () => {
        const today = "2026-12-31";
        const gym = demoPlan(today).workouts.filter((w) => "exercises" in w && w.exercises.length > 0);
        assert.ok(gym.length >= 36, `three a week for 13 weeks: ${gym.length}`);
        const days = gym.map((w) => w.day).sort();
        assert.equal(days[0], "2026-10-01");
        assert.ok(days[days.length - 1] < today, "nothing on today itself");
        for (const w of gym) {
            if (!("exercises" in w)) continue;
            for (const e of w.exercises) {
                if (e.key === SEED_OWN.key) continue;
                const lib = libraryExercise(e.key);
                assert.ok(lib, e.key);
                assert.deepEqual([e.name, e.measure, e.bodyweight], [lib.name, lib.measure, lib.bodyweight], "names and measures are the list's");
            }
        }
        const bench = gym.flatMap((w) => ("exercises" in w ? w.exercises : []).filter((e) => e.key === "bench_press").map((e) => Math.max(...e.sets.map((s) => s.weightG ?? 0))));
        assert.ok(bench[bench.length - 1] > bench[0], "the heaviest bench set goes up");
        assert.ok(gym.some((w) => "exercises" in w && w.exercises.every((e) => e.bodyweight)), "a bodyweight-only session, for the calisthenics estimate");
        assert.ok(gym.some((w) => "exercises" in w && w.exercises.some((e) => e.key === SEED_OWN.key)), "and an own exercise");
    });

    it("seeds another made-up account with --email, leaving demo alone, and refuses a real address", async () => {
        const demo = await api.db().collection("snw_users").findOne({ email: DEMO_EMAIL });
        const demoWorkouts = demo ? await api.db().collection("snw_workouts").countDocuments({ userId: demo._id }) : 0;
        const lines: string[] = [];
        assert.equal(await runSeed({ write: true, email: "someone@gmail.com", log: (s) => lines.push(s) }), null);
        assert.equal(await api.db().collection("snw_users").countDocuments({ email: "someone@gmail.com" }), 0);
        assert.match(lines.join("\n"), /only the demo account or a made-up @example\.test one/);
        await runSeed({ write: true, email: "seed-check@example.test", log: () => undefined });
        const user = await api.db().collection("snw_users").findOne({ email: "seed-check@example.test" });
        assert.ok(user);
        if (demo) assert.equal(await api.db().collection("snw_workouts").countDocuments({ userId: demo._id }), demoWorkouts, "demo untouched");
        const login = await api.send("POST", "/auth/login", { email: "seed-check@example.test", password: "demo-pass-1234" });
        assert.equal(login.status, 200);
        const token = login.json.data.accessToken as string;
        const stats = await api.send("GET", "/exercises/stats", undefined, { Authorization: `Bearer ${token}` });
        assert.equal(stats.status, 200);
        const keys = stats.json.data.items.map((s: { key: string }) => s.key).sort();
        assert.deepEqual(keys, ["back_squat", "bench_press", "lat_pulldown", "m:seedarcher", "plank", "push_up"]);
        const archer = stats.json.data.items.find((s: { key: string }) => s.key === SEED_OWN.key);
        assert.equal(archer.name, "Archer push-up", "the own exercise is the account's");
        api.resetLimits();
    });
});
