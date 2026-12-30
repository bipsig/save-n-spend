import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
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
