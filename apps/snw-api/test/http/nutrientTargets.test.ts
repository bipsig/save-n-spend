import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";

// SNW-67 batch 3: the user's own nutrient targets and own figures' nutrients, with export and restore.

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);
const cid = () => `t-${randomBytes(6).toString("hex")}`;
const goals = { kcalTarget: 2000, workoutsPerWeek: 4, targetWeightG: 68_000, waterGlasses: 8 };
const targets = { prot: 120_000, fib: 30_000 };
const poha = { name: "poha", foodId: "mine:poha", source: "mine", qty: 1.5, unit: "plate", grams: 270, kcal: 405 };
const meal = (items: unknown[]) => ({ clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "breakfast", text: null, parser: "rules", items });

const exportOf = async (u: TestUser) => {
    const r = await u.send("GET", "/export");
    assert.equal(r.status, 200);
    resetUserLimits(u.id);
    return r.json as Record<string, any>;
};

describe("nutrient targets", () => {
    it("starts with none, saves the keys sent, and every read shows the same set", async () => {
        const u = await api.user("targets-set");
        assert.deepEqual((await u.send("GET", "/me")).json.data.user.nutrientTargets, {});
        const r = await u.send("PUT", "/nutrient-targets", targets);
        assert.deepEqual([r.status, r.json.data.nutrientTargets, r.json.message], [200, targets, "Targets saved"]);
        assert.deepEqual((await u.send("GET", "/me")).json.data.user.nutrientTargets, targets);
        assert.deepEqual((await u.send("GET", "/day?date=2026-12-20")).json.data.nutrients.targets, targets);
        assert.deepEqual((await u.send("GET", "/nutrients/days?from=2026-12-01&to=2026-12-20")).json.data.targets, targets);
        const doc = await api.db().collection("snw_users").findOne({ _id: oid(u.id) });
        assert.deepEqual(doc!.nutrientTargets, targets, "only the keys sent are stored: no zeros, no nulls");
    });

    it("replaces the set: a key left out has no target, and {} clears them all", async () => {
        const u = await api.user("targets-replace");
        await u.send("PUT", "/nutrient-targets", targets);
        assert.deepEqual((await u.send("PUT", "/nutrient-targets", { prot: 100_000 })).json.data.nutrientTargets, { prot: 100_000 });
        assert.deepEqual((await u.send("PUT", "/nutrient-targets", {})).json.data.nutrientTargets, {});
        assert.deepEqual((await u.send("GET", "/me")).json.data.user.nutrientTargets, {});
        const doc = await api.db().collection("snw_users").findOne({ _id: oid(u.id) });
        assert.equal(doc!.nutrientTargets, undefined);
    });

    it("survives an older app's PUT /goals, which replaces all four goals", async () => {
        const u = await api.user("targets-goals");
        await u.send("PUT", "/nutrient-targets", targets);
        // A 0.2.0 phone sends the four goals and nothing else; a body that tries to carry targets is refused.
        assert.equal((await u.send("PUT", "/goals", goals)).status, 200);
        assert.equal((await u.send("PUT", "/goals", { ...goals, nutrientTargets: {} })).status, 400);
        assert.equal((await u.send("PUT", "/goals", { ...goals, kcalTarget: null })).status, 200);
        const me = (await u.send("GET", "/me")).json.data.user;
        assert.deepEqual([me.nutrientTargets, me.goals.kcalTarget], [targets, null]);
        // And the other way round: a target save leaves the goals alone.
        await u.send("PUT", "/nutrient-targets", { na: 2_000_000 });
        assert.deepEqual((await u.send("GET", "/me")).json.data.user.goals, { ...goals, kcalTarget: null });
    });

    it("refuses 0, a typo-sized number, a fraction of the stored unit and a key it doesn't track", async () => {
        const u = await api.user("targets-bad");
        const msg = async (body: unknown) => {
            const r = await u.send("PUT", "/nutrient-targets", body);
            assert.equal(r.status, 400, JSON.stringify(body));
            return r.json.message;
        };
        assert.equal(await msg({ prot: 0 }), "Protein's target is more than 0. Remove it instead");
        assert.equal(await msg({ prot: 1_000_001 }), "That's more than 1,000 g");
        assert.equal(await msg({ na: 50_000_001 }), "That's more than 50,000 mg");
        assert.equal(await msg({ prot: 1.5 }), "Protein can have at most 3 decimals");
        await msg({ kcal: 2000 });
        await msg({ prot: "120" });
        assert.equal((await u.send("PUT", "/nutrient-targets", { prot: 1_000_000 })).status, 200, "the ceiling itself is taken");
    });
});

describe("own figures with nutrients", () => {
    it("stores only the nutrients typed, tracks a meal with them, and drops them when the figure is saved without", async () => {
        const u = await api.user("own-nutr");
        const put = await u.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 270, nutrientsPerUnit: { prot: 6_000, sug: 0, na: 300_000 } });
        assert.equal(put.status, 200, put.text);
        assert.deepEqual(put.json.data.myFood.nutrientsPerUnit, { prot: 6_000, sug: 0, na: 300_000 }, "0 typed stays 0; a blank stays absent");
        const m = (await u.send("POST", "/meals", meal([poha]))).json.data.meal;
        assert.deepEqual(m.items[0].nutrients, { n: { prot: 9_000, sug: 0, na: 450_000 } });
        assert.equal(m.nutrients.n.prot, 9_000);
        assert.equal(m.nutrients.miss.carb, 1, "a nutrient not typed is not known for the meal");
        assert.equal(m.nutrients.miss.prot, undefined);

        const plain = await u.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 270 });
        assert.equal(plain.json.data.myFood.nutrientsPerUnit, null);
        const doc = await api.db().collection("snw_myfoods").findOne({ userId: oid(u.id), key: "poha" });
        assert.equal(doc!.nutrientsPerUnit, undefined);
        const later = (await u.send("POST", "/meals", meal([poha]))).json.data.meal;
        assert.equal(later.items[0].nutrients.untracked, "noFigures");
        const day = (await u.send("GET", "/day?date=2026-12-20")).json.data;
        assert.equal(day.meals[0].nutrients.n.prot, 9_000, "a saved meal keeps its pinned figures");
        assert.deepEqual((await u.send("GET", "/my-foods")).json.data.items[0].nutrientsPerUnit, null);
    });

    it("tracks the meal the figure was saved from, though its kcal per unit was rounded", async () => {
        const u = await api.user("own-nutr-round");
        // What the app sends for 5 ladoo typed at 102 kcal with 10 g protein: 102 / 5 rounds to 20.
        const put = await u.send("PUT", "/my-foods/ladoo", { label: "ladoo", unit: "piece", grams: 30, kcalPerUnit: 20, nutrientsPerUnit: { prot: 2_000 } });
        assert.equal(put.status, 200, put.text);
        const ladoo = { name: "ladoo", foodId: "mine:ladoo", source: "mine", qty: 5, unit: "piece", grams: 150, kcal: 102 };
        const m = (await u.send("POST", "/meals", meal([ladoo]))).json.data.meal;
        assert.deepEqual(m.items[0].nutrients, { n: { prot: 10_000 } });
        assert.equal(m.nutrients.n.prot, 10_000);
    });

    it("takes only the Main nutrients, and none negative; {} and null both mean none", async () => {
        const u = await api.user("own-nutr-bad");
        const body = (n: unknown) => ({ label: "Poha", unit: "plate", kcalPerUnit: 270, nutrientsPerUnit: n });
        assert.equal((await u.send("PUT", "/my-foods/poha", body({ vc: 1_000 }))).status, 400, "vitamins aren't typed into a figure");
        assert.equal((await u.send("PUT", "/my-foods/poha", body({ prot: -1 }))).json.message, "Protein can't be negative");
        assert.equal((await u.send("PUT", "/my-foods/poha", body({ prot: 1_000_001 }))).json.message, "That's more than 1,000 g");
        assert.equal((await u.send("PUT", "/my-foods/poha", body({}))).json.data.myFood.nutrientsPerUnit, null);
        assert.equal((await u.send("PUT", "/my-foods/poha", body(null))).json.data.myFood.nutrientsPerUnit, null);
    });
});

describe("export and restore of targets and own nutrients", () => {
    it("keeps a blank blank through the file, and restores both into an account that has none", async () => {
        const from = await api.user("targets-export");
        await from.send("PUT", "/nutrient-targets", { prot: 120_000 });
        await from.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 270, nutrientsPerUnit: { prot: 6_000, sug: 0 } });
        await from.send("PUT", "/my-foods/chai", { label: "Chai", unit: "cup", kcalPerUnit: 90 });
        await from.send("POST", "/meals", meal([poha]));
        const file = await exportOf(from);
        assert.deepEqual(file.user.nutrientTargets, { prot: 120_000 });
        const byKey = Object.fromEntries(file.myFoods.map((f: { key: string }) => [f.key, f]));
        assert.deepEqual(byKey.poha.nutrientsPerUnit, { prot: 6_000, sug: 0 });
        assert.equal(byKey.chai.nutrientsPerUnit, null);

        const to = await api.user("targets-restore");
        const r = await to.send("POST", "/restore", file);
        assert.equal(r.status, 200, r.text);
        assert.equal(r.json.data.added.nutrientTargets, true);
        assert.deepEqual((await to.send("GET", "/me")).json.data.user.nutrientTargets, { prot: 120_000 });
        const mine = Object.fromEntries((await to.send("GET", "/my-foods")).json.data.items.map((f: { key: string }) => [f.key, f]));
        assert.deepEqual([mine.poha.nutrientsPerUnit, mine.chai.nutrientsPerUnit], [{ prot: 6_000, sug: 0 }, null]);
        const doc = await api.db().collection("snw_myfoods").findOne({ userId: oid(to.id), key: "chai" });
        assert.equal(doc!.nutrientsPerUnit, undefined);
        // The restored meal is worked out with the file's own figure, as a save would.
        const day = (await to.send("GET", "/day?date=2026-12-20")).json.data;
        assert.deepEqual(day.meals[0].items[0].nutrients, { n: { prot: 9_000, sug: 0 } });

        // A second export of the restored account says the same.
        const again = await exportOf(to);
        assert.deepEqual([again.user.nutrientTargets, again.myFoods.map((f: { nutrientsPerUnit: unknown }) => f.nutrientsPerUnit)], [{ prot: 120_000 }, [null, { prot: 6_000, sug: 0 }]]);
        resetUserLimits(to.id);
    });

    it("never changes targets the account has, and the account's own figure wins over the file's", async () => {
        const from = await api.user("targets-keep-from");
        await from.send("PUT", "/nutrient-targets", { prot: 120_000 });
        await from.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 270, nutrientsPerUnit: { prot: 6_000 } });
        await from.send("POST", "/meals", meal([poha]));
        const file = await exportOf(from);
        const to = await api.user("targets-keep-to");
        await to.send("PUT", "/nutrient-targets", { fib: 25_000 });
        await to.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 270 });
        const r = await to.send("POST", "/restore", file);
        assert.equal(r.json.data.added.nutrientTargets, false);
        assert.deepEqual((await to.send("GET", "/me")).json.data.user.nutrientTargets, { fib: 25_000 });
        const day = (await to.send("GET", "/day?date=2026-12-20")).json.data;
        assert.equal(day.meals[0].items[0].nutrients.untracked, "noFigures", "the account's figure has no nutrients");
        resetUserLimits(to.id);
    });

    it("refuses a file whose targets aren't valid, and takes a 0.2.x file with none", async () => {
        const u = await api.user("targets-bad-file");
        const base = { app: "snack-n-sweat", version: 1, exportedAt: new Date().toISOString(), meals: [] };
        const bad = await u.send("POST", "/restore", { ...base, user: { nutrientTargets: { prot: 0 } } });
        assert.deepEqual([bad.status, bad.json.issues?.[0]?.path], [400, "user.nutrientTargets"]);
        const unknown = await u.send("POST", "/restore", { ...base, user: { nutrientTargets: { kcal: 1 } } });
        assert.equal(unknown.status, 400);
        const old = await u.send("POST", "/restore", { ...base, user: { goals }, myFoods: [{ key: "chai", label: "Chai", unit: "cup", grams: null, kcalPerUnit: 90, updatedAt: "2026-12-01T00:00:00.000Z" }] });
        assert.equal(old.status, 200, old.text);
        assert.equal(old.json.data.added.nutrientTargets, false);
        assert.deepEqual((await u.send("GET", "/me")).json.data.user.nutrientTargets, {});
        resetUserLimits(u.id);
    });
});
