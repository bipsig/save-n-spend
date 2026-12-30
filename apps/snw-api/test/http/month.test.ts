import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi } from "../harness";
import { addDays, dayKeyInZone } from "../../src/utils/timezone";

const api = useTestApi();
const cid = () => `m-${randomBytes(6).toString("hex")}`;
const item = (kcal: number) => ({ name: "thali", foodId: null, source: "guess", qty: 1, unit: "plate", grams: 400, kcal });
const goals = { kcalTarget: 2000, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null };

/** No route backdates an account, and the calendar counts from its first day. */
const madeOn = (userId: string, iso: string) => api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(userId) }, { $set: { createdAt: new Date(iso) } });

describe("GET /day/month", () => {
    it("lists the month's days with a meal, each within the target or not by the day rule, and no kcal", async () => {
        const u = await api.user("month");
        const other = await api.user("month-other");
        await madeOn(u.id, "2026-10-15T00:00:00Z");
        await u.send("PUT", "/goals", goals);
        // Times are UTC; the account is in Kolkata (+5:30).
        for (const [eatenAt, kcal] of [
            ["2026-11-03T03:00:00Z", 1200], ["2026-11-03T13:00:00Z", 800], // 2,000 exactly: within
            ["2026-11-04T08:00:00Z", 2050], // over
            ["2026-11-30T19:00:00Z", 500], // 1 Dec 00:30 in Kolkata: December's
            ["2026-10-31T18:00:00Z", 400], // 31 Oct 23:30 in Kolkata: October's
        ] as const) {
            const r = await u.send("POST", "/meals", { clientId: cid(), eatenAt, slot: "lunch", parser: "picker", items: [item(kcal)] });
            assert.equal(r.status, 201, r.text);
        }
        await other.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-11-05T05:00:00Z", slot: "lunch", parser: "picker", items: [item(999)] });

        const r = await u.send("GET", "/day/month?month=2026-11");
        assert.equal(r.status, 200, r.text);
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        assert.deepEqual(r.json.data, {
            month: "2026-11",
            today,
            since: "2026-10-15",
            kcalTarget: 2000,
            days: [
                { day: "2026-11-03", meals: 2, withinTarget: true },
                { day: "2026-11-04", meals: 1, withinTarget: false },
            ],
        });
        assert.ok(!/kcal"?:\s*\d/.test(JSON.stringify(r.json.data.days)), "no day carries kcal");
        assert.deepEqual((await u.send("GET", "/day/month?month=2026-10")).json.data.days, [{ day: "2026-10-31", meals: 1, withinTarget: true }]);
        const theirs = (await other.send("GET", "/day/month?month=2026-11")).json.data;
        assert.deepEqual([theirs.since, theirs.days], ["2026-11-05", [{ day: "2026-11-05", meals: 1, withinTarget: null }]], "another user's meals are theirs; one older than their account moves their since back");
    });

    it("never counts today as within, and has no answer without a target", async () => {
        const u = await api.user("month-today");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: new Date().toISOString(), slot: "snack", parser: "picker", items: [item(100)] });
        const noTarget = (await u.send("GET", `/day/month?month=${today.slice(0, 7)}`)).json.data;
        assert.deepEqual([noTarget.kcalTarget, noTarget.days], [null, [{ day: today, meals: 1, withinTarget: null }]]);
        await u.send("PUT", "/goals", goals);
        assert.equal((await u.send("GET", `/day/month?month=${today.slice(0, 7)}`)).json.data.days[0].withinTarget, null, "today isn't over");
    });

    it("starts at the account's first day, or its first meal's day when older, and refuses a future or malformed month", async () => {
        const u = await api.user("month-bounds");
        await madeOn(u.id, "2026-02-27T00:00:00Z");
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-02-28T06:00:00Z", slot: "lunch", parser: "picker", items: [item(500)] });
        const feb = (await u.send("GET", "/day/month?month=2026-02")).json.data;
        assert.deepEqual([feb.since, feb.days.map((d: { day: string }) => d.day)], ["2026-02-27", ["2026-02-28"]]);
        assert.equal((await u.send("GET", "/me")).json.data.user.firstDay, "2026-02-27");
        // A restore brings meals from before sign-up: they show, and the calendar reaches them.
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-01-20T06:00:00Z", slot: "lunch", parser: "picker", items: [item(500)] });
        const jan = (await u.send("GET", "/day/month?month=2026-01")).json.data;
        assert.deepEqual([jan.since, jan.days.map((d: { day: string }) => d.day)], ["2026-01-20", ["2026-01-20"]]);
        assert.equal((await u.send("GET", "/me")).json.data.user.firstDay, "2026-01-20");
        assert.equal((await u.send("PATCH", "/me", { timeZone: "Pacific/Auckland" })).json.data.user.firstDay, "2026-01-20", "PATCH /me sends it too");
        await u.send("PATCH", "/me", { timeZone: "Asia/Kolkata" });
        assert.deepEqual((await u.send("GET", "/day/month?month=2025-12")).json.data.days, [], "a month before any history");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const next = addDays(`${today.slice(0, 7)}-28`, 7).slice(0, 7);
        const future = await u.send("GET", `/day/month?month=${next}`);
        assert.deepEqual([future.status, future.json.message], [400, "That month is in the future"]);
        for (const bad of ["2026-13", "2026-1", "2019-12", "", "2026-12-01"]) assert.equal((await u.send("GET", `/day/month?month=${bad}`)).status, 400, bad);
        assert.equal((await u.send("GET", "/day/month")).status, 400);
        assert.equal((await api.send("GET", "/day/month?month=2026-12")).status, 401);
    });
});

describe("target weight milestones", () => {
    const target = (targetWeightG: number | null) => ({ kcalTarget: null, workoutsPerWeek: null, targetWeightG, waterGlasses: null });
    const startOf = async (userId: string) => (await api.db().collection("snw_users").findOne({ _id: new Types.ObjectId(userId) }))?.targetStart ?? null;

    it("starts the way at the latest weight when a target is set, and lists the quarters the average reached", async () => {
        const u = await api.user("ms-set");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const d = (n: number) => addDays(today, n);
        await u.send("PUT", `/weights/${d(-40)}`, { weightG: 82_000 });
        await u.send("PUT", `/weights/${d(-20)}`, { weightG: 80_000 });
        assert.equal(await startOf(u.id), null, "no target, no start");
        await u.send("PUT", "/goals", target(76_000));
        assert.deepEqual(await startOf(u.id), { day: d(-20), weightG: 80_000 });
        for (const [n, weightG] of [[-19, 79_000], [-18, 78_500], [-17, 78_000]] as const) await u.send("PUT", `/weights/${d(n)}`, { weightG });
        // Averages since the start: 80, 79.5, 79.17, 78.875 → a quarter (79) on d(-17).
        const r = await u.send("GET", "/weights?range=1m");
        assert.deepEqual(r.json.data.milestones, { start: { day: d(-20), weightG: 80_000 }, reached: [{ quarter: 1, day: d(-17) }] });
        assert.deepEqual((await u.send("GET", "/weights?range=1m")).json.data.items[0], { day: d(-20), weightG: 80_000 });
        assert.deepEqual((await u.send("GET", "/weights?range=all")).json.data.milestones, r.json.data.milestones, "the same whatever the range");

        await u.send("PUT", "/goals", target(76_000));
        assert.deepEqual(await startOf(u.id), { day: d(-20), weightG: 80_000 }, "the same target sent again keeps its start");
        await u.send("PUT", "/goals", target(74_000));
        assert.deepEqual(await startOf(u.id), { day: d(-17), weightG: 78_000 }, "a new target starts a new way");
        assert.deepEqual((await u.send("GET", "/weights")).json.data.milestones.reached, []);
        await u.send("PUT", "/goals", target(null));
        assert.equal(await startOf(u.id), null, "clearing the target clears it");
        assert.deepEqual((await u.send("GET", "/weights")).json.data.milestones, { start: null, reached: [] });
    });

    it("fills a missing start from the first weigh-in after a target, or from the first weight ever", async () => {
        const fresh = await api.user("ms-fresh");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        await fresh.send("PUT", "/goals", target(70_000));
        assert.equal(await startOf(fresh.id), null, "no weight yet");
        await fresh.send("PUT", `/weights/${today}`, { weightG: 75_000 });
        assert.deepEqual(await startOf(fresh.id), { day: today, weightG: 75_000 });
        await fresh.send("PUT", `/weights/${today}`, { weightG: 74_000 });
        assert.deepEqual(await startOf(fresh.id), { day: today, weightG: 75_000 }, "set once");

        // A target set before milestones: no start stored, so the first read takes the first weight ever.
        const old = await api.user("ms-old");
        await old.send("PUT", `/weights/${addDays(today, -60)}`, { weightG: 90_000 });
        await old.send("PUT", `/weights/${addDays(today, -5)}`, { weightG: 88_000 });
        await old.send("PUT", "/goals", target(80_000));
        await api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(old.id) }, { $unset: { targetStart: "" } });
        const r = await old.send("GET", "/weights?range=1m");
        assert.deepEqual(r.json.data.milestones.start, { day: addDays(today, -60), weightG: 90_000 });
        assert.deepEqual(await startOf(old.id), { day: addDays(today, -60), weightG: 90_000 }, "and keeps it");
        const other = await api.user("ms-other");
        assert.deepEqual((await other.send("GET", "/weights")).json.data.milestones, { start: null, reached: [] }, "another user's weights never count");
    });

    it("puts the start in the export file", async () => {
        const u = await api.user("ms-export");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        await u.send("PUT", `/weights/${today}`, { weightG: 75_000 });
        await u.send("PUT", "/goals", target(70_000));
        const f = JSON.parse((await u.send("GET", "/export?format=json")).text);
        assert.deepEqual(f.targetStart, { day: today, weightG: 75_000 });
    });
});
