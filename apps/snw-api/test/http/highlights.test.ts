import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { addDays, dayKeyInZone } from "../../src/utils/timezone";

const api = useTestApi();
const cid = () => `m-${randomBytes(6).toString("hex")}`;
const item = (name: string, kcal: number, unit = "plate") => ({ name, foodId: null, source: "guess", qty: 1, unit, grams: 300, kcal });

/** No route backdates an account, and the cold-start gate counts from its first day. */
const madeDaysAgo = (userId: string, days: number) =>
    api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(userId) }, { $set: { createdAt: new Date(Date.now() - days * 86_400_000) } });

/** Noon in Kolkata on `day`. */
const noonOf = (day: string) => `${day}T06:30:00.000Z`;

const eat = async (u: TestUser, day: string, items: ReturnType<typeof item>[]) => {
    const r = await u.send("POST", "/meals", { clientId: cid(), eatenAt: noonOf(day), slot: "lunch", parser: "picker", items });
    assert.equal(r.status, 201, r.text);
    return r.json.data.meal._id as string;
};

describe("GET /highlights", () => {
    it("works out the account's own runs and repeats, and a saved usual meal ends its note", async () => {
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const u = await api.user("hl");
        const other = await api.user("hl-other");
        await madeDaysAgo(u.id, 30);
        await u.send("PUT", "/goals", { kcalTarget: 2000, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null });
        let last = "";
        for (let i = 6; i >= 1; i--) last = await eat(u, addDays(today, -i), [item("Poha", 300), item("chai", 100, "cup")]);
        // Another user's heavy days fall on the same dates and change nothing here.
        for (let i = 6; i >= 1; i--) await eat(other, addDays(today, -i), [item("Thali", 3000)]);

        const r = await u.send("GET", "/highlights");
        assert.equal(r.status, 200, r.text);
        assert.equal(r.json.data.date, today);
        assert.equal(r.json.data.warmingUp, false);
        const byRule = Object.fromEntries(r.json.data.highlights.map((h: { ruleId: string }) => [h.ruleId, h]));
        assert.deepEqual(Object.keys(byRule).sort(), ["repeat_meal", "target_run"]);
        assert.equal(byRule.target_run.key, `target_run:${addDays(today, -6)}:5`);
        assert.deepEqual(byRule.target_run.figures, { days: { kind: "days", value: 6 } });
        assert.equal(byRule.repeat_meal.title, "Poha, chai, {times} times in two weeks");
        assert.equal(byRule.repeat_meal.action.mealId, last, "the newest of the repeats");

        const saved = await u.send("POST", "/usual-meals", { fromMealId: byRule.repeat_meal.action.mealId, name: byRule.repeat_meal.action.name });
        assert.equal(saved.status, 201, saved.text);
        const after = (await u.send("GET", "/highlights")).json.data.highlights.map((h: { ruleId: string }) => h.ruleId);
        assert.deepEqual(after, ["target_run"], "already a usual meal");

        const theirs = (await other.send("GET", "/highlights")).json.data;
        assert.deepEqual([theirs.warmingUp, theirs.highlights], [true, []], "a new account warms up whatever it logged");
    });

    it("names the newest exercise record of the week, one at most, from the account's own workouts (SNW-120)", async () => {
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const u = await api.user("hl-ex");
        const other = await api.user("hl-ex-other");
        await madeDaysAgo(u.id, 60);
        for (let i = 5; i >= 1; i--) await eat(u, addDays(today, -i), [item("Idli", 200)]);
        const gym = async (who: TestUser, day: string, hour: number, exercises: unknown[]) => {
            resetUserLimits(who.id);
            const r = await who.send("POST", "/workouts", { clientId: cid(), at: `${day}T${String(hour).padStart(2, "0")}:00:00.000Z`, kind: "gym", minutes: 45, effort: "moderate", exercises });
            assert.equal(r.status, 201, r.text);
        };
        const bench = (kg: number) => ({ key: "bench_press", measure: "weight", sets: [{ reps: 8, weightG: kg * 1000 }] });
        const push = (reps: number) => ({ key: "push_up", measure: "reps", sets: [{ reps }] });
        for (const back of [40, 30, 20]) await gym(u, addDays(today, -back), 6, [bench(50), push(20)]);
        // Someone else's heavier sets on the same days change nothing here.
        for (const back of [40, 30, 20, 1]) await gym(other, addDays(today, -back), 6, [bench(100)]);
        await gym(u, addDays(today, -1), 6, [bench(52.5)]);
        await gym(u, addDays(today, -1), 7, [push(25)]);

        resetUserLimits(u.id);
        const r = await u.send("GET", "/highlights");
        assert.equal(r.status, 200, r.text);
        const records = r.json.data.highlights.filter((h: { ruleId: string }) => h.ruleId === "exercise_best");
        assert.equal(records.length, 1, "two records this week, one note");
        assert.deepEqual(records[0], {
            ruleId: "exercise_best", key: "exercise_best:push_up:25", rank: 70, title: "Most reps of push-ups in one set yet: {reps}", body: null,
            figures: { reps: { kind: "reps", value: 25 } }, route: "/progress?view=exercises&key=push_up", action: null,
        });
    });

    it("warms up for a 3-day-old account", async () => {
        const u = await api.user("hl-new");
        await madeDaysAgo(u.id, 3);
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        for (let i = 3; i >= 0; i--) await eat(u, addDays(today, -i), [item("Idli", 200)]);
        assert.deepEqual((await u.send("GET", "/highlights")).json.data, { date: today, highlights: [], warmingUp: true });
    });

    it("stays behind sign-in and the current notice", async () => {
        assert.equal((await api.send("GET", "/highlights")).status, 401);
        const u = await api.user("hl-notice");
        await api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        const r = await u.send("GET", "/highlights");
        assert.deepEqual([r.status, r.json.code], [403, "consent_update_required"]);
    });
});

describe("GET /highlights: protein and fibre runs (SNW-113)", () => {
    const put = (u: TestUser, body: unknown) => u.send("PUT", "/nutrient-targets", body);
    /** An own figure with 20 g protein and 8 g fibre a plate, so a meal's nutrients are fully known. */
    const ownDal = async (u: TestUser) => {
        const r = await u.send("PUT", "/my-foods/dal", { label: "Dal", unit: "plate", kcalPerUnit: 300, nutrientsPerUnit: { prot: 20_000, fib: 8_000 } });
        assert.equal(r.status, 200, r.text);
    };
    const dal = (qty: number) => ({ name: "dal", foodId: "mine:dal", source: "mine", qty, unit: "plate", grams: 250 * qty, kcal: 300 * qty });
    const eat = async (u: TestUser, day: string, items: unknown[]) => {
        resetUserLimits(u.id);
        const r = await u.send("POST", "/meals", { clientId: cid(), eatenAt: noonOf(day), slot: "lunch", parser: "picker", items });
        assert.equal(r.status, 201, r.text);
    };
    const madeAgo = (u: TestUser, days: number) => madeDaysAgo(u.id, days);
    const nutrientRuns = async (u: TestUser) => {
        resetUserLimits(u.id);
        const r = await u.send("GET", "/highlights");
        assert.equal(r.status, 200, r.text);
        return { warmingUp: r.json.data.warmingUp, runs: r.json.data.highlights.filter((h: { ruleId: string }) => h.ruleId === "protein_run" || h.ruleId === "fibre_run") };
    };

    it("counts the account's own days against its own targets and kinds, today included for Reach", async () => {
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const u = await api.user("kinds-hl");
        const other = await api.user("kinds-hl-other");
        await madeAgo(u, 30);
        await madeAgo(other, 30);
        await ownDal(u);
        await ownDal(other);
        // Five finished days and today with 3 plates (60 g protein, 24 g fibre).
        for (let i = 5; i >= 0; i--) await eat(u, addDays(today, -i), [dal(3)]);
        // The other account eats 1 plate on the same days and sets the same targets.
        for (let i = 5; i >= 0; i--) await eat(other, addDays(today, -i), [dal(1)]);
        await put(u, { targets: { prot: 60_000, fib: 30_000 }, kinds: { fib: "limit" } });
        await put(other, { prot: 60_000, fib: 30_000 });

        const mine = await nutrientRuns(u);
        assert.equal(mine.warmingUp, false);
        assert.deepEqual(mine.runs.map((h: { key: string }) => h.key), [`protein_run:reach:${addDays(today, -5)}:5`, `fibre_run:limit:${addDays(today, -5)}:5`], "both sent; protein first on a tie");
        assert.deepEqual(mine.runs.map((h: { figures: { days: { value: number } } }) => h.figures.days.value), [6, 5], "Reach counts today; a Limit ends yesterday");
        assert.equal(mine.runs[0].title, "Protein target reached {days} days in a row");
        assert.equal(mine.runs[0].route, "/progress?view=nutrients&key=prot");
        assert.equal(mine.runs[1].title, "Within your fibre limit {days} days in a row");

        const theirs = await nutrientRuns(other);
        assert.deepEqual(theirs.runs, [], "their 20 g and 8 g a day never reach their own Reach targets, whatever this account ate");

        await put(u, { fib: 30_000 });
        assert.deepEqual((await nutrientRuns(u)).runs.map((h: { key: string }) => h.key), [`fibre_run:limit:${addDays(today, -5)}:5`], "protein's target removed takes its run away; the plain map keeps fibre's Limit");
        await put(u, { targets: { fib: 30_000 }, kinds: { fib: "reach" } });
        assert.deepEqual((await nutrientRuns(u)).runs, [], "fibre flipped to Reach: 24 g never reaches 30 g");
    });

    it("warms up: a 3-day-old account gets no nutrient run", async () => {
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const u = await api.user("kinds-hl-new");
        await madeAgo(u, 3);
        await ownDal(u);
        for (let i = 3; i >= 0; i--) await eat(u, addDays(today, -i), [dal(3)]);
        await put(u, { prot: 60_000 });
        assert.deepEqual(await nutrientRuns(u), { warmingUp: true, runs: [] });
    });
});
