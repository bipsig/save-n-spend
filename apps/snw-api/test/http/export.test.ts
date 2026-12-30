import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { useTestApi } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { csvCell } from "../../src/services/exportService";
import { DEMO_EMAIL, runSeed, seedRefusal } from "../../src/scripts/seed";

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
});
