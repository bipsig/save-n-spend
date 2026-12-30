import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { useTestApi } from "../harness";
import { snwConnection } from "../../src/config/db";
import { streakFrom } from "../../src/services/dayService";
import { addDays, dayKeyInZone } from "../../src/utils/timezone";

const api = useTestApi();
const cid = () => `d-${randomBytes(6).toString("hex")}`;
const item = (kcal: number) => ({ name: "thali", foodId: null, source: "guess", qty: 1, unit: "plate", grams: 400, kcal });
const goals = { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 };

describe("status", () => {
    it("answers without sign-in, and says unavailable while the database is closed", async () => {
        const r = await api.send("GET", "/status");
        assert.deepEqual([r.status, r.json.data], [200, { available: true, currentNotice: 1 }]);
        await snwConnection.close();
        try {
            const down = await api.send("GET", "/status");
            assert.deepEqual([down.status, down.json.data], [200, { available: false, currentNotice: 1 }]);
        }
        finally {
            await snwConnection.openUri(process.env.SNW_MONGO_URI!, { dbName: api.dbName });
        }
    });
});

describe("goals, weight and water", () => {
    it("replaces the goals as a whole, nulls clearing one", async () => {
        const u = await api.user("goals");
        const r = await u.send("PUT", "/goals", goals);
        assert.deepEqual([r.status, r.json.data.goals], [200, goals]);
        assert.deepEqual((await u.send("GET", "/me")).json.data.user.goals, goals);
        const cleared = await u.send("PUT", "/goals", { ...goals, targetWeightG: null });
        assert.equal(cleared.json.data.goals.targetWeightG, null);
        assert.equal((await u.send("PUT", "/goals", { kcalTarget: 2000 })).status, 400, "all four are sent");
        assert.equal((await u.send("PUT", "/goals", { ...goals, kcalTarget: 2025 })).json.message, "Daily calories goes in steps of 50");
        assert.equal((await u.send("PUT", "/goals", { ...goals, kcalTarget: 900 })).json.message, "Daily calories is too small");
        assert.equal((await u.send("PUT", "/goals", { ...goals, waterGlasses: 21 })).status, 400);
    });

    it("keeps one weight a day, lists a range with the target, and refuses the future", async () => {
        const u = await api.user("weight");
        const other = await api.user("weight-other");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        await u.send("PUT", "/goals", goals);
        assert.equal((await u.send("PUT", `/weights/${addDays(today, -100)}`, { weightG: 73_000 })).status, 200);
        await u.send("PUT", `/weights/${addDays(today, -10)}`, { weightG: 72_000 });
        const again = await u.send("PUT", `/weights/${addDays(today, -10)}`, { weightG: 71_500 });
        assert.deepEqual([again.status, again.json.data.weight.weightG], [200, 71_500]);
        const month = await u.send("GET", "/weights?range=1m");
        assert.deepEqual(month.json.data, { items: [{ day: addDays(today, -10), weightG: 71_500 }], targetG: 68_000, milestones: { start: { day: addDays(today, -100), weightG: 73_000 }, reached: [] } });
        assert.equal((await u.send("GET", "/weights")).json.data.items.length, 2, "all by default");
        assert.equal((await other.send("GET", "/weights")).json.data.items.length, 0);
        assert.equal((await u.send("PUT", `/weights/${addDays(today, 3)}`, { weightG: 70_000 })).json.message, "That date is in the future");
        assert.equal((await u.send("PUT", `/weights/${today}`, { weightG: 19_999 })).json.message, "Weight is too small");
        assert.equal((await u.send("PUT", "/weights/2026-13-01", { weightG: 70_000 })).status, 404, "a day that doesn't exist");
        assert.equal((await u.send("GET", "/weights?range=2y")).status, 400);
        assert.equal((await other.send("DELETE", `/weights/${addDays(today, -10)}`)).status, 404, "another user's day is theirs alone");
        assert.equal((await u.send("DELETE", `/weights/${addDays(today, -10)}`)).status, 204);
        assert.equal((await u.send("DELETE", `/weights/${addDays(today, -10)}`)).status, 404);
    });

    it("sets water by day", async () => {
        const u = await api.user("water");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const r = await u.send("PUT", `/water/${today}`, { glasses: 5 });
        assert.deepEqual([r.status, r.json.data], [200, { day: today, glasses: 5 }]);
        assert.equal((await u.send("PUT", `/water/${today}`, { glasses: 6 })).json.data.glasses, 6);
        assert.equal((await u.send("PUT", `/water/${today}`, { glasses: 41 })).status, 400);
        assert.equal((await u.send("PUT", `/water/${today}`, { glasses: -1 })).status, 400);
    });
});

describe("GET /day", () => {
    it("adds up the day: eaten vs target, burned beside it, the week, weight change, water and the streak", async () => {
        const u = await api.user("today");
        const other = await api.user("today-other");
        await u.send("PUT", "/goals", goals);
        await u.send("PUT", "/weights/2026-11-20", { weightG: 72_000 });
        await u.send("PUT", "/weights/2026-12-22", { weightG: 71_400 });
        await u.send("PUT", "/water/2026-12-24", { glasses: 5 });
        // Times are UTC; the account is in Kolkata (+5:30).
        for (const [eatenAt, kcal] of [["2026-12-24T03:00:00Z", 420], ["2026-12-24T08:00:00Z", 1000], ["2026-12-23T08:00:00Z", 900], ["2026-12-21T19:00:00Z", 300], ["2026-12-20T08:00:00Z", 500]] as const) {
            const r = await u.send("POST", "/meals", { clientId: cid(), eatenAt, slot: "lunch", parser: "picker", items: [item(kcal)] });
            assert.equal(r.status, 201, r.text);
        }
        await other.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-24T05:00:00Z", slot: "lunch", parser: "picker", items: [item(999)] });
        const w = (at: string, extra: Record<string, unknown>) => u.send("POST", "/workouts", { clientId: cid(), at, minutes: 45, effort: "easy", ...extra });
        await w("2026-12-24T12:30:00Z", { kind: "sport", sport: "badminton" });
        await w("2026-12-24T13:30:00Z", { kind: "other" });
        await w("2026-12-21T02:00:00Z", { kind: "walk" });
        await w("2026-12-20T02:00:00Z", { kind: "walk" });

        const r = await u.send("GET", "/day?date=2026-12-24");
        assert.equal(r.status, 200, r.text);
        const d = r.json.data;
        assert.deepEqual(d.kcal, { eaten: 1420, target: 2000 });
        assert.deepEqual(d.burned, { kcal: 290, workouts: 1 });
        assert.deepEqual(d.meals.map((m: { kcal: number }) => m.kcal), [420, 1000], "that day's meals, in order");
        assert.deepEqual(d.workouts, { today: 2, week: 3, goal: 4 }, "Monday 21 to Sunday 27");
        assert.deepEqual(d.weight, { latestG: 71_400, day: "2026-12-22", change30dG: -600 });
        assert.deepEqual(d.water, { glasses: 5, goal: 8 });
        assert.equal(d.streakDays, 3, "24, 23 and 22 (21 Dec 19:00 UTC is 22 Dec in Kolkata); nothing on the 21st breaks it");

        const next = (await u.send("GET", "/day?date=2026-12-25")).json.data;
        assert.deepEqual([next.kcal.eaten, next.meals.length, next.streakDays, next.water.glasses, next.burned.kcal], [0, 0, 3, 0, 0], "a day with nothing yet keeps yesterday's streak");
        const gap = (await u.send("GET", "/day?date=2026-12-26")).json.data;
        assert.equal(gap.streakDays, 0);
        const early = (await u.send("GET", "/day?date=2026-11-01")).json.data;
        assert.deepEqual(early.weight, { latestG: null, day: null, change30dG: null });
    });

    it("defaults to today in the user's zone and refuses a bad date", async () => {
        const u = await api.user("default-day");
        const r = await u.send("GET", "/day");
        assert.equal(r.json.data.date, dayKeyInZone(new Date(), "Asia/Kolkata"));
        assert.deepEqual([r.json.data.kcal.target, r.json.data.workouts.goal, r.json.data.water.goal, r.json.data.streakDays], [null, null, null, 0]);
        assert.equal((await u.send("GET", "/day?date=24-12-2026")).status, 400);
        assert.equal((await api.send("GET", "/day")).status, 401);
    });

    it("counts a streak in a row only", () => {
        assert.equal(streakFrom("2026-12-24", ["2026-12-24", "2026-12-23", "2026-12-21"]), 2);
        assert.equal(streakFrom("2026-12-24", ["2026-12-23", "2026-12-22"]), 2);
        assert.equal(streakFrom("2026-12-24", ["2026-12-22"]), 0);
        assert.equal(streakFrom("2026-03-01", ["2026-03-01", "2026-02-28", "2026-02-27"]), 3, "across a month end");
        assert.equal(streakFrom("2026-12-24", []), 0);
    });
});
