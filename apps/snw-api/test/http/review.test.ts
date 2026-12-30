import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { addDays, dayKeyInZone, isoWeekday } from "../../src/utils/timezone";

const api = useTestApi();
const cid = () => `r-${randomBytes(6).toString("hex")}`;
const item = (kcal: number) => ({ name: "thali", foodId: null, source: "guess", qty: 1, unit: "plate", grams: 400, kcal });
const meal = (u: TestUser, eatenAt: string, kcal: number) =>
    u.send("POST", "/meals", { clientId: cid(), eatenAt, slot: "lunch", parser: "rules", items: [item(kcal)] });
const START = "2026-12-21";

describe("weekly review", () => {
    it("works out a week from the same per-day figures as GET /day and the PDF", async () => {
        const u = await api.user("review");
        await u.send("PUT", "/goals", { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: null, waterGlasses: 8 });
        await u.send("PUT", "/weights/2026-12-20", { weightG: 71_600 });
        await meal(u, "2026-12-21T06:00:00Z", 1900);
        await meal(u, "2026-12-22T06:00:00Z", 2100);
        await meal(u, "2026-12-22T14:00:00Z", 100);
        // Sunday 23:50 in Kolkata stays in its week; Monday 00:10 is the next one.
        await meal(u, "2026-12-27T18:20:00Z", 1500);
        await meal(u, "2026-12-27T18:40:00Z", 999);
        await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-21T12:00:00Z", kind: "run", minutes: 30, effort: "moderate" });
        const circuit = [{ key: "push_up", measure: "reps", sets: [{ reps: 20 }] }, { key: "plank", measure: "time", sets: [{ seconds: 60 }, { seconds: 45 }] }];
        const other = await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-23T12:00:00Z", kind: "other", minutes: 20, effort: "easy", exercises: circuit });
        assert.equal(other.status, 201, other.text);
        await u.send("PUT", "/weights/2026-12-27", { weightG: 71_200 });
        resetUserLimits(u.id);

        const r = await u.send("GET", `/review/week?start=${START}`);
        assert.equal(r.status, 200, r.text);
        const w = r.json.data;
        assert.deepEqual(w.week, { start: START, end: "2026-12-27" });
        assert.deepEqual([w.from, w.state], [START, "full"]);
        assert.deepEqual(w.goals, { kcalTarget: 2000, workoutsPerWeek: 4 });
        assert.deepEqual(w.food.days.map((d: { kcal: number | null }) => d.kcal), [1900, 2200, null, null, null, null, 1500]);
        assert.deepEqual([w.food.loggedDays, w.food.countedDays, w.food.avgKcal], [3, 7, Math.round(5600 / 3)]);
        assert.equal(w.workouts.count, 2);
        assert.equal(w.workouts.minutes, 50);
        assert.equal(w.workouts.estimated, 1, "the run has an estimate from the weight; Other never does");
        assert.ok(w.workouts.burnedKcal > 0);
        assert.deepEqual(w.workouts.items.map((x: { day: string; kind: string; exercises: number }) => [x.day, x.kind, x.exercises]), [["2026-12-21", "run", 0], ["2026-12-23", "other", 2]], "how many exercises, not their sets");
        assert.deepEqual(w.weight, { weighIns: 1, lastG: 71_200, lastDay: "2026-12-27", previousG: 71_600, previousDay: "2026-12-20", changeG: -400, firstEver: false });
        assert.doesNotMatch(r.text, /"_id"|userId|clientId/);

        // The same days as GET /day and the PDF's figures.
        const report = (await u.send("GET", `/export/report?from=${START}&to=2026-12-27`)).json.data;
        for (const date of ["2026-12-21", "2026-12-22", "2026-12-27"]) {
            const day = (await u.send("GET", `/day?date=${date}`)).json.data;
            const reviewed = w.food.days.find((d: { day: string }) => d.day === date);
            assert.equal(reviewed.kcal, day.kcal.eaten, date);
            assert.equal(reviewed.kcal, report.days.find((d: { day: string }) => d.day === date).eatenKcal, date);
        }
        // The PDF keeps exactly its own fields.
        assert.deepEqual(Object.keys(report.days[0]).sort(), ["burnedKcal", "day", "eatenKcal", "nutrients", "waterGlasses", "weightG", "workouts"]);

        // A zone change after the entries were saved moves none of them.
        assert.equal((await u.send("PATCH", "/me", { timeZone: "America/Los_Angeles" })).status, 200);
        const after = (await u.send("GET", `/review/week?start=${START}`)).json.data;
        assert.deepEqual(after.food, w.food);
        resetUserLimits(u.id);
    });

    it("refuses a day that isn't a Monday, and a week that isn't over in the user's zone", async () => {
        const u = await api.user("review-bad");
        const notMonday = await u.send("GET", "/review/week?start=2026-12-22");
        assert.deepEqual([notMonday.status, notMonday.json.code, notMonday.json.message], [400, "invalid_input", "A week starts on a Monday"]);
        assert.equal((await u.send("GET", "/review/week?start=2026-02-30")).status, 400);
        assert.equal((await u.send("GET", "/review/week")).status, 400);
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const monday = addDays(today, 1 - isoWeekday(today));
        const current = await u.send("GET", `/review/week?start=${monday}`);
        assert.deepEqual([current.status, current.json.message], [400, "That week hasn't finished yet"]);
        assert.equal((await u.send("GET", `/review/week?start=${addDays(monday, 7)}`)).status, 400);
        assert.equal((await u.send("GET", `/review/week?start=${addDays(monday, -7)}`)).status, 200, "the week just ended");
    });

    it("gives an empty week with nothing logged, and null goals as they are", async () => {
        const u = await api.user("review-empty");
        await u.send("PUT", "/water/2026-12-15", { glasses: 3 });
        const r = await u.send("GET", "/review/week?start=2026-12-14");
        assert.equal(r.status, 200, r.text);
        const w = r.json.data;
        assert.equal(w.state, "empty", "water alone isn't a logged day");
        assert.deepEqual(w.goals, { kcalTarget: null, workoutsPerWeek: null });
        assert.deepEqual([w.food.loggedDays, w.food.avgKcal, w.workouts.count, w.workouts.burnedKcal, w.weight.lastG], [0, null, 0, null, null]);
    });

    it("counts a first week from the day the account was made", async () => {
        const u = await api.user("review-first");
        // No route sets when an account was made.
        await api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(u.id) }, { $set: { createdAt: new Date("2026-12-23T05:00:00Z") } });
        await meal(u, "2026-12-24T06:00:00Z", 1800);
        await u.send("PUT", "/weights/2026-12-24", { weightG: 74_000 });
        const w = (await u.send("GET", `/review/week?start=${START}`)).json.data;
        assert.deepEqual([w.state, w.from, w.food.countedDays, w.food.days[0].day], ["first", "2026-12-23", 5, "2026-12-23"]);
        assert.deepEqual([w.weight.firstEver, w.weight.changeG], [true, null]);
    });

    it("never counts another account's entries", async () => {
        const u = await api.user("review-own");
        const other = await api.user("review-other");
        await meal(other, "2026-12-22T06:00:00Z", 2500);
        await other.send("PUT", "/weights/2026-12-22", { weightG: 80_000 });
        const w = (await u.send("GET", `/review/week?start=${START}`)).json.data;
        assert.deepEqual([w.state, w.food.loggedDays, w.weight.weighIns], ["empty", 0, 0]);
    });

    it("stays behind sign-in and the current notice", async () => {
        assert.equal((await api.send("GET", `/review/week?start=${START}`)).status, 401);
        const u = await api.user("review-notice");
        await api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        const r = await u.send("GET", `/review/week?start=${START}`);
        assert.deepEqual([r.status, r.json.code], [403, "consent_update_required"]);
    });
});
