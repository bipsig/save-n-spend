import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";

// SNW-113 batch 1: a kind per nutrient target (Reach or Limit), the two PUT bodies, every reply
// that carries targets, and export and restore. The runs over HTTP are in highlights.test.ts.

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);
const cid = () => `k-${randomBytes(6).toString("hex")}`;
const stored = async (u: TestUser) => api.db().collection("snw_users").findOne({ _id: oid(u.id) });
const put = (u: TestUser, body: unknown) => u.send("PUT", "/nutrient-targets", body);
const me = async (u: TestUser) => (await u.send("GET", "/me")).json.data.user;

const eat = async (u: TestUser, day: string, items: unknown[]) => {
    resetUserLimits(u.id);
    const r = await u.send("POST", "/meals", { clientId: cid(), eatenAt: `${day}T06:30:00.000Z`, slot: "lunch", parser: "picker", items });
    assert.equal(r.status, 201, r.text);
};

describe("target kinds: PUT /nutrient-targets", () => {
    it("an account with no targets reads {} kinds on /me, and one that never saved a kind reads the defaults", async () => {
        const u = await api.user("kinds-none");
        const user = await me(u);
        assert.ok("nutrientTargetKinds" in user, "always sent, so the app knows this server has kinds");
        assert.deepEqual([user.nutrientTargets, user.nutrientTargetKinds], [{}, {}]);
        // An account from before kinds: targets stored, no kinds. No route makes one now.
        await api.db().collection("snw_users").updateOne({ _id: oid(u.id) }, { $set: { nutrientTargets: { prot: 60_000, na: 2_000_000, ca: 1_000_000 } } });
        assert.deepEqual((await me(u)).nutrientTargetKinds, { prot: "reach", na: "limit", ca: "reach" });
    });

    it("an older app's plain map gives new targets their default and keeps a saved kind", async () => {
        const u = await api.user("kinds-v1");
        const r = await put(u, { prot: 60_000, sug: 50_000 });
        assert.deepEqual([r.status, r.json.data], [200, { nutrientTargets: { prot: 60_000, sug: 50_000 }, nutrientTargetKinds: { prot: "reach", sug: "limit" } }]);
        assert.deepEqual((await stored(u))!.nutrientTargetKinds, { prot: "reach", sug: "limit" }, "stored for every target, defaults too");
        assert.equal((await put(u, { targets: { prot: 60_000, sug: 50_000 }, kinds: { prot: "limit" } })).status, 200);
        // The older app's next save: its exact body, the numbers only.
        const v1 = await put(u, { prot: 70_000, sug: 50_000, fib: 30_000 });
        assert.deepEqual(v1.json.data.nutrientTargetKinds, { prot: "limit", sug: "limit", fib: "reach" }, "protein keeps the Limit picked on a newer phone");
        assert.deepEqual((await me(u)).nutrientTargetKinds, { prot: "limit", sug: "limit", fib: "reach" });
    });

    it("the second body sets kinds; a target left out of kinds keeps its stored kind or takes the default", async () => {
        const u = await api.user("kinds-v2");
        const r = await put(u, { targets: { prot: 60_000, carb: 200_000 }, kinds: { prot: "limit", carb: "reach" } });
        assert.deepEqual([r.status, r.json.message, r.json.data.nutrientTargetKinds], [200, "Targets saved", { prot: "limit", carb: "reach" }]);
        const next = await put(u, { targets: { prot: 60_000, carb: 200_000, fib: 30_000 }, kinds: { carb: "limit" } });
        assert.deepEqual(next.json.data.nutrientTargetKinds, { prot: "limit", carb: "limit", fib: "reach" });
        assert.deepEqual((await stored(u))!.nutrientTargetKinds, { prot: "limit", carb: "limit", fib: "reach" });
    });

    it("removing a target drops its kind, and {} unsets both maps in the stored document", async () => {
        const u = await api.user("kinds-drop");
        await put(u, { targets: { prot: 60_000, fib: 30_000 }, kinds: { prot: "limit", fib: "limit" } });
        assert.deepEqual((await put(u, { fib: 30_000 })).json.data, { nutrientTargets: { fib: 30_000 }, nutrientTargetKinds: { fib: "limit" } });
        assert.deepEqual((await put(u, { prot: 60_000, fib: 30_000 })).json.data.nutrientTargetKinds, { prot: "reach", fib: "limit" }, "protein comes back with its default, not the old Limit");
        assert.deepEqual((await put(u, { targets: {}, kinds: {} })).json.data, { nutrientTargets: {}, nutrientTargetKinds: {} });
        const doc = await stored(u);
        assert.deepEqual([doc!.nutrientTargets, doc!.nutrientTargetKinds], [undefined, undefined]);
        await put(u, { prot: 60_000 });
        assert.deepEqual((await put(u, {})).json.data, { nutrientTargets: {}, nutrientTargetKinds: {} });
        const again = await stored(u);
        assert.deepEqual([again!.nutrientTargets, again!.nutrientTargetKinds], [undefined, undefined]);
    });

    it("each message reads the same through either body", async () => {
        const u = await api.user("kinds-msg");
        const msg = async (body: unknown) => {
            const r = await put(u, body);
            assert.equal(r.status, 400, JSON.stringify(body));
            return [r.json.message, r.json.issues?.[0]?.path];
        };
        const both = async (targets: Record<string, unknown>, path: string, message: string) => {
            assert.deepEqual(await msg(targets), [message, path]);
            assert.deepEqual(await msg({ targets, kinds: {} }), [message, `targets.${path}`]);
        };
        await both({ prot: 0 }, "prot", "Protein's target is more than 0. Remove it instead");
        await both({ prot: 1_000_001 }, "prot", "That's more than 1,000 g");
        await both({ na: 50_000_001 }, "na", "That's more than 50,000 mg");
        await both({ prot: 1.5 }, "prot", "Protein can have at most 3 decimals");
        assert.deepEqual(await msg({ targets: { prot: 60_000 }, kinds: { fib: "reach" } }), ["Fibre has a kind but no target", "kinds.fib"]);
        assert.deepEqual(await msg({ targets: { prot: 60_000 }, kinds: { prot: "atLeast" } }), ["A target is Reach or Limit", "kinds.prot"]);
        assert.deepEqual(await msg({ targets: { prot: 60_000 }, kinds: { prot: null } }), ["A target is Reach or Limit", "kinds.prot"]);
        assert.equal((await msg({ targets: { prot: 60_000 }, kinds: { kcal: "reach" } }))[0], "This request had something the server didn't expect. Please update the app");
        assert.equal((await msg({ targets: { prot: 60_000 }, kinds: {}, extra: 1 }))[0], "This request had something the server didn't expect. Please update the app");
        assert.equal((await msg({ targets: { prot: 60_000 } }))[0], "A value is required", "the second body needs both maps");
        assert.equal((await msg({ prot: 60_000, kinds: { prot: "reach" } }))[0], "This request had something the server didn't expect. Please update the app", "kinds beside a plain map");
        assert.deepEqual((await me(u)).nutrientTargets, {}, "nothing refused was saved");
    });

    it("an idempotent retry of the second body gets the same reply", async () => {
        const u = await api.user("kinds-idem");
        const body = { targets: { prot: 60_000 }, kinds: { prot: "limit" } };
        const first = await u.send("PUT", "/nutrient-targets", body, { "Idempotency-Key": "kinds-idem-1" });
        const again = await u.send("PUT", "/nutrient-targets", body, { "Idempotency-Key": "kinds-idem-1" });
        assert.deepEqual([again.status, again.headers.get("idempotent-replayed"), again.json.data], [200, "true", first.json.data]);
        const other = await u.send("PUT", "/nutrient-targets", { prot: 60_000 }, { "Idempotency-Key": "kinds-idem-1" });
        assert.equal(other.status, 422, "the same key with the plain map is another body");
    });

    it("never touches the goals, and an older app's PUT /goals never touches the kinds", async () => {
        const u = await api.user("kinds-goals");
        await put(u, { targets: { prot: 60_000 }, kinds: { prot: "limit" } });
        assert.equal((await u.send("PUT", "/goals", { kcalTarget: 2000, workoutsPerWeek: 3, targetWeightG: null, waterGlasses: 8 })).status, 200);
        assert.deepEqual((await me(u)).nutrientTargetKinds, { prot: "limit" });
    });
});

describe("target kinds in every reply that carries targets", () => {
    it("/day, /nutrients/days, /review/week and /export/report send the same kinds as /me", async () => {
        const u = await api.user("kinds-replies");
        // One non-default kind, so a read that dropped the stored map would show.
        await put(u, { targets: { prot: 60_000, na: 2_000_000 }, kinds: { prot: "limit" } });
        const kinds = { prot: "limit", na: "limit" };
        assert.deepEqual((await me(u)).nutrientTargetKinds, kinds);
        assert.deepEqual((await u.send("GET", "/day?date=2026-12-20")).json.data.nutrients.targetKinds, kinds);
        assert.deepEqual((await u.send("GET", "/day")).json.data.nutrients.targetKinds, kinds);
        assert.deepEqual((await u.send("GET", "/nutrients/days?from=2026-12-01&to=2026-12-20")).json.data.targetKinds, kinds);
        await eat(u, "2026-12-15", [{ name: "Idli", foodId: null, source: "guess", qty: 2, unit: "piece", grams: 100, kcal: 150 }]);
        const week = (await u.send("GET", "/review/week?start=2026-12-14")).json.data;
        assert.deepEqual([week.nutrients.targets, week.nutrients.targetKinds], [{ prot: 60_000, na: 2_000_000 }, kinds]);
        resetUserLimits(u.id);
        const report = await u.send("GET", "/export/report?from=2026-12-01&to=2026-12-20");
        assert.equal(report.status, 200, report.text);
        assert.deepEqual([report.json.data.nutrientTargets, report.json.data.nutrientTargetKinds], [{ prot: 60_000, na: 2_000_000 }, kinds]);
        resetUserLimits(u.id);
    });

    it("an account with no targets sends {} beside {}", async () => {
        const u = await api.user("kinds-replies-none");
        assert.deepEqual((await u.send("GET", "/day?date=2026-12-20")).json.data.nutrients.targetKinds, {});
        assert.deepEqual((await u.send("GET", "/nutrients/days?from=2026-12-01&to=2026-12-20")).json.data.targetKinds, {});
        resetUserLimits(u.id);
        assert.deepEqual((await u.send("GET", "/export/report?from=2026-12-01&to=2026-12-20")).json.data.nutrientTargetKinds, {});
        resetUserLimits(u.id);
    });
});

describe("target kinds through export and restore", () => {
    const base = { app: "snack-n-sweat", version: 1, exportedAt: new Date().toISOString(), meals: [] };
    const exportOf = async (u: TestUser) => {
        const r = await u.send("GET", "/export");
        assert.equal(r.status, 200);
        resetUserLimits(u.id);
        return r.json as Record<string, any>;
    };

    it("round trips: export, restore into a fresh account, the same kinds", async () => {
        const from = await api.user("kinds-export");
        await put(from, { targets: { prot: 60_000, fib: 30_000, ca: 1_000_000 }, kinds: { prot: "limit", ca: "limit" } });
        const file = await exportOf(from);
        assert.deepEqual(file.user.nutrientTargetKinds, { prot: "limit", fib: "reach", ca: "limit" });
        assert.equal(file.version, 1, "an added field: the version stays");
        const to = await api.user("kinds-import");
        const r = await to.send("POST", "/restore", file);
        assert.deepEqual([r.status, r.json.data.added.nutrientTargets], [200, true]);
        assert.deepEqual((await me(to)).nutrientTargetKinds, { prot: "limit", fib: "reach", ca: "limit" });
        assert.deepEqual((await stored(to))!.nutrientTargetKinds, { prot: "limit", fib: "reach", ca: "limit" });
        resetUserLimits(to.id);
    });

    it("a file from before kinds restores with the defaults", async () => {
        const u = await api.user("kinds-old-file");
        const r = await u.send("POST", "/restore", { ...base, user: { nutrientTargets: { prot: 60_000, na: 2_000_000 } } });
        assert.equal(r.status, 200, r.text);
        assert.deepEqual((await me(u)).nutrientTargetKinds, { prot: "reach", na: "limit" });
        assert.deepEqual((await stored(u))!.nutrientTargetKinds, { prot: "reach", na: "limit" });
        resetUserLimits(u.id);
    });

    it("a file kind for a target the file lacks, or an unknown kind, refuses the file at user.nutrientTargetKinds", async () => {
        const u = await api.user("kinds-bad-file");
        const refused = async (user: unknown) => {
            const r = await u.send("POST", "/restore", { ...base, user });
            assert.equal(r.status, 400, r.text);
            resetUserLimits(u.id);
            return [r.json.issues?.[0]?.path, r.json.issues?.[0]?.message];
        };
        assert.deepEqual(await refused({ nutrientTargets: { prot: 60_000 }, nutrientTargetKinds: { fib: "reach" } }), ["user.nutrientTargetKinds", "Fibre has a kind but no target"]);
        assert.deepEqual(await refused({ nutrientTargets: { prot: 60_000 }, nutrientTargetKinds: { prot: "most" } }), ["user.nutrientTargetKinds", "A target is Reach or Limit"]);
        assert.deepEqual(await refused({ nutrientTargetKinds: { prot: "reach" } }), ["user.nutrientTargetKinds", "Protein has a kind but no target"]);
        assert.equal((await refused({ nutrientTargets: { prot: 60_000 }, nutrientTargetKinds: { kcal: "reach" } }))[0], "user.nutrientTargetKinds");
        assert.deepEqual((await me(u)).nutrientTargets, {}, "nothing was added");
        const empty = await u.send("POST", "/restore", { ...base, user: { nutrientTargets: {}, nutrientTargetKinds: {} } });
        assert.equal(empty.status, 200, "an export of an account with no targets restores");
        resetUserLimits(u.id);
    });

    it("an account with targets keeps its own kinds", async () => {
        const u = await api.user("kinds-keep");
        await put(u, { targets: { prot: 60_000 }, kinds: { prot: "limit" } });
        const r = await u.send("POST", "/restore", { ...base, user: { nutrientTargets: { prot: 90_000, fib: 30_000 }, nutrientTargetKinds: { prot: "reach", fib: "limit" } } });
        assert.deepEqual([r.status, r.json.data.added.nutrientTargets], [200, false]);
        const user = await me(u);
        assert.deepEqual([user.nutrientTargets, user.nutrientTargetKinds], [{ prot: 60_000 }, { prot: "limit" }]);
        resetUserLimits(u.id);
    });
});
