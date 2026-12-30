import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { useTestApi } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";

const api = useTestApi();
const cid = () => `p-${randomBytes(6).toString("hex")}`;
const roti = { name: "roti", foodId: "fdc:100", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 240 };
const dal = { name: "dal makhani", foodId: "recipe:dal-makhani", source: "recipe", qty: 1, unit: "katori", grams: 150, kcal: 330 };

describe("export report", () => {
    it("gives every day of the range with the figures GET /day gives for that day", async () => {
        const u = await api.user("report");
        await u.send("PUT", "/goals", { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 });
        // 27 Dec: no weight yet, so its walk has no estimate. 28 Dec: weight, meals, a run. 29 Dec: water only.
        await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-27T04:00:00Z", kind: "walk", minutes: 30, effort: "easy" });
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-27T06:00:00Z", slot: "lunch", parser: "rules", items: [roti] });
        await u.send("PUT", "/weights/2026-12-28", { weightG: 71_400 });
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-28T03:00:00Z", slot: "breakfast", parser: "rules", text: "two rotis", items: [roti] });
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-28T15:00:00Z", slot: "dinner", parser: "rules", items: [roti, dal] });
        await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-28T12:00:00Z", kind: "run", minutes: 30, effort: "moderate" });
        await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-28T13:00:00Z", kind: "other", minutes: 20, effort: "easy" });
        await u.send("PUT", "/water/2026-12-29", { glasses: 6 });
        resetUserLimits(u.id);

        const r = await u.send("GET", "/export/report?from=2026-12-26&to=2026-12-29");
        assert.equal(r.status, 200, r.text);
        assert.equal(r.headers.get("cache-control"), "no-store");
        const report = r.json.data;
        assert.deepEqual(report.range, { from: "2026-12-26", to: "2026-12-29" });
        assert.deepEqual(report.goals, { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 });
        assert.equal(report.meals, undefined, "meals only when asked");
        assert.deepEqual(report.days.map((d: { day: string }) => d.day), ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"]);
        assert.deepEqual(report.days[0], { day: "2026-12-26", eatenKcal: 0, burnedKcal: null, workouts: 0, waterGlasses: null, weightG: null, nutrients: null });

        // Three sample days against GET /day.
        for (const date of ["2026-12-27", "2026-12-28", "2026-12-29"]) {
            const day = (await u.send("GET", `/day?date=${date}`)).json.data;
            const row = report.days.find((d: { day: string }) => d.day === date);
            assert.equal(row.eatenKcal, day.kcal.eaten, date);
            assert.equal(row.burnedKcal ?? 0, day.burned.kcal, date);
            assert.equal(row.burnedKcal === null, day.burned.workouts === 0, date);
            assert.equal(row.workouts, day.workouts.today, date);
            assert.equal(row.waterGlasses ?? 0, day.water.glasses, date);
            assert.equal(row.weightG, day.weight.day === date ? day.weight.latestG : null, date);
        }
        const d28 = report.days[2];
        assert.equal(d28.eatenKcal, 810);
        assert.equal(d28.workouts, 2, "Other counts as a workout, with no estimate");
        assert.equal(report.days[1].burnedKcal, null, "a workout with no estimate is not a 0");
        assert.equal(report.streakDays, 2);
        resetUserLimits(u.id);
    });

    it("lists every meal with meals=1, and never another account's", async () => {
        const u = await api.user("report-meals");
        const other = await api.user("report-other");
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-28T15:00:00Z", slot: "dinner", parser: "rules", text: "rotis <b>and</b> dal", items: [roti, dal] });
        await other.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-28T15:00:00Z", slot: "dinner", parser: "rules", text: "someone else's dinner", items: [roti] });
        await other.send("PUT", "/water/2026-12-28", { glasses: 9 });
        const r = await u.send("GET", "/export/report?from=2026-12-28&to=2026-12-28&meals=1");
        assert.equal(r.status, 200, r.text);
        assert.deepEqual(r.json.data.meals, [{
            day: "2026-12-28", eatenAt: "2026-12-28T15:00:00.000Z", slot: "dinner", text: "rotis <b>and</b> dal", kcal: 570,
            items: [{ name: "roti", qty: 2, unit: "piece", kcal: 240 }, { name: "dal makhani", qty: 1, unit: "katori", kcal: 330 }],
        }]);
        assert.equal(r.json.data.days[0].waterGlasses, null);
        assert.doesNotMatch(r.text, /someone else|"_id"|userId|clientId/);
        resetUserLimits(u.id);
    });

    it("size gives each day's meals as the characters of their printed item lines, only this account's, outside the export allowance", async () => {
        const u = await api.user("report-size");
        const other = await api.user("report-size-other");
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-28T15:00:00Z", slot: "dinner", parser: "rules", text: null, items: [roti, dal] });
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-28T05:00:00Z", slot: "breakfast", parser: "rules", text: null, items: [roti] });
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-29T05:00:00Z", slot: "breakfast", parser: "rules", text: null, items: [dal] });
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T05:00:00Z", slot: "breakfast", parser: "rules", text: null, items: [dal] });
        await other.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-28T15:00:00Z", slot: "dinner", parser: "rules", text: null, items: [roti] });
        // As printed: "roti (2 piece, 240 kcal)" is 24 and "dal makhani (1 katori, 330 kcal)" 32, each plus ", ".
        const printed = { roti: "roti (2 piece, 240 kcal), ".length, dal: "dal makhani (1 katori, 330 kcal), ".length };
        resetUserLimits(u.id);
        const r = await u.send("GET", "/export/report/size?from=2026-12-28&to=2026-12-29");
        assert.equal(r.status, 200, r.text);
        assert.equal(r.headers.get("cache-control"), "no-store");
        // Newest day first; a day's meals in the order they were eaten (breakfast before dinner).
        assert.deepEqual(r.json.data, { days: [{ day: "2026-12-29", itemChars: [printed.dal] }, { day: "2026-12-28", itemChars: [printed.roti, printed.roti + printed.dal] }], exercises: 0 });
        assert.doesNotMatch(r.text, /roti|dal|_id|userId/);
        const none = await u.send("GET", "/export/report/size?from=2026-11-01&to=2026-11-30");
        assert.deepEqual(none.json.data, { days: [], exercises: 0 });
        for (let i = 0; i < 12; i++) assert.equal((await u.send("GET", "/export/report/size?from=2026-12-01&to=2026-12-02")).status, 200);
        assert.equal((await u.send("GET", "/export/report?from=2026-12-01&to=2026-12-02")).status, 200, "the size reads leave the export allowance alone");
        assert.equal((await u.send("GET", "/export/report/size?from=2026-12-29&to=2026-12-01")).status, 400);
        assert.equal((await u.send("GET", "/export/report/size?from=2026-01-01&to=2027-01-02")).status, 400);
        assert.equal((await api.send("GET", "/export/report/size?from=2026-12-01&to=2026-12-02")).status, 401);
        resetUserLimits(u.id);
    });

    it("refuses a range over 366 days, backwards or malformed, and shares the export allowance", async () => {
        const u = await api.user("report-range");
        const year = await u.send("GET", "/export/report?from=2026-01-01&to=2027-01-01");
        assert.equal(year.status, 200, "a leap year's worth fits");
        assert.equal(year.json.data.days.length, 366);
        for (const [q, message] of [
            ["from=2026-01-01&to=2027-01-02", "Pick at most 366 days"],
            ["from=2026-12-29&to=2026-12-01", "The start date is after the end date"],
            ["from=2026-13-01&to=2026-12-01", "That date isn't valid"],
            ["to=2026-12-01", undefined],
        ] as const) {
            const r = await u.send("GET", `/export/report?${q}`);
            assert.deepEqual([r.status, r.json.code], [400, "invalid_input"], q);
            if (message) assert.equal(r.json.message, message);
        }
        resetUserLimits(u.id);
        for (let i = 0; i < 10; i++) await u.send("GET", "/export/report?from=2026-12-01&to=2026-12-02");
        assert.equal((await u.send("GET", "/export?format=json")).status, 429, "the file and the report share 10 an hour");
        resetUserLimits(u.id);
        assert.equal((await api.send("GET", "/export/report?from=2026-12-01&to=2026-12-02")).status, 401);
    });
});
