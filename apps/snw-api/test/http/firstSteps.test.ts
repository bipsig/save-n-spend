import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { useTestApi } from "../harness";

const api = useTestApi();
const cid = () => `fs-${randomBytes(6).toString("hex")}`;
const roti = { name: "roti", foodId: "fdc:100", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 240 };

describe("GET /me firstSteps", () => {
    it("is all false for a new account and turns on with each first entry, never from another account", async () => {
        const u = await api.user("steps");
        const other = await api.user("steps-other");
        const steps = async () => {
            const r = await u.send("GET", "/me");
            assert.equal(r.status, 200, r.text);
            return r.json.data.firstSteps;
        };
        assert.deepEqual(await steps(), { meal: false, workout: false, weight: false, usualMeal: false });

        const theirs = (await other.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", parser: "picker", items: [roti] })).json.data.meal;
        await other.send("POST", "/usual-meals", { fromMealId: theirs._id });
        await other.send("POST", "/workouts", { clientId: cid(), at: "2026-12-20T12:00:00Z", kind: "walk", minutes: 30, effort: "easy" });
        await other.send("PUT", "/weights/2026-12-20", { weightG: 70_000 });
        assert.deepEqual(await steps(), { meal: false, workout: false, weight: false, usualMeal: false });

        const meal = (await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", parser: "picker", items: [roti] })).json.data.meal;
        assert.deepEqual(await steps(), { meal: true, workout: false, weight: false, usualMeal: false });
        assert.equal((await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-20T12:00:00Z", kind: "walk", minutes: 30, effort: "easy" })).status, 201);
        assert.equal((await u.send("PUT", "/weights/2026-12-20", { weightG: 71_000 })).status, 200);
        assert.equal((await u.send("POST", "/usual-meals", { fromMealId: meal._id })).status, 201);
        assert.deepEqual(await steps(), { meal: true, workout: true, weight: true, usualMeal: true });

        // Derived on every read: deleting the only meal takes its tick away again.
        assert.equal((await u.send("DELETE", `/meals/${meal._id}`)).status, 204);
        assert.equal((await steps()).meal, false);
    });
});
