import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { request } from "http";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { styleProblems } from "../../src/utils/messages";

const api = useTestApi();
const cid = () => `r-${randomBytes(6).toString("hex")}`;
const roti = { name: "roti", foodId: "fdc:100", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 240 };
const dal = { name: "dal makhani", foodId: "recipe:dal-makhani", source: "recipe", qty: 1, unit: "katori", grams: 150, kcal: 330 };

/** An account with one of everything a restore reads, on 20 and 21 Dec. */
const filled = async (tag: string): Promise<TestUser> => {
    const u = await api.user(tag);
    await u.send("PUT", "/goals", { kcalTarget: 2000, workoutsPerWeek: 3, targetWeightG: 68_000, waterGlasses: 8 });
    await u.send("PUT", "/weights/2026-12-20", { weightG: 70_000 });
    await u.send("PUT", "/water/2026-12-20", { glasses: 6 });
    await u.send("PUT", "/water/2026-12-21", { glasses: 4 });
    const meal = (await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", text: "two rotis and dal", parser: "rules", items: [roti, dal] })).json.data.meal;
    await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-21T14:00:00Z", slot: "dinner", text: null, parser: "picker", items: [roti] });
    await u.send("POST", "/usual-meals", { fromMealId: meal._id, name: "Office lunch" });
    await u.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 270 });
    await u.send("POST", "/workouts", { clientId: cid(), at: "2026-12-21T12:00:00Z", kind: "walk", minutes: 30, effort: "easy" });
    resetUserLimits(u.id);
    return u;
};

const exportOf = async (u: TestUser) => {
    const r = await u.send("GET", "/export");
    assert.equal(r.status, 200);
    resetUserLimits(u.id);
    return r.json as Record<string, any>;
};

const restore = (u: TestUser, file: unknown, headers?: Record<string, string>) => u.send("POST", "/restore", file, headers);

const counts = async (userId: string) => {
    const db = api.db();
    const id = new Types.ObjectId(userId);
    const n = (c: string) => db.collection(c).countDocuments({ userId: id });
    return { meals: await n("snw_meals"), workouts: await n("snw_workouts"), weights: await n("snw_weights"), water: await n("snw_days"), usualMeals: await n("snw_usualmeals"), myFoods: await n("snw_myfoods") };
};

describe("restore", () => {
    it("adds a whole export to an empty account, with days, totals and estimates worked out again, and a second run adds nothing", async () => {
        const from = await filled("restore-from");
        const file = await exportOf(from);
        // Figures in the file are not trusted: the server works them out from the items.
        file.meals[0].kcal = 1;
        file.meals[0].day = "1999-01-01";
        file.workouts[0].kcalBurned = 9999;
        const to = await api.user("restore-to");
        const r = await restore(to, file);
        assert.equal(r.status, 200, r.text);
        assert.deepEqual(r.json.data, {
            added: { meals: 2, workouts: 1, weights: 1, water: 2, usualMeals: 1, myFoods: 1, myExercises: 0, routines: 0, goals: true, nutrientTargets: false },
            skipped: { meals: 0, workouts: 0, weights: 0, water: 0, usualMeals: 0, myFoods: 0, myExercises: 0, routines: 0 },
            nameClashes: 0,
        });
        assert.equal(r.json.message, "Restore done");
        const day = (await to.send("GET", "/day?date=2026-12-20")).json.data;
        assert.equal(day.kcal.eaten, 570);
        assert.equal(day.kcal.target, 2000);
        assert.equal(day.meals[0].day, "2026-12-20");
        assert.equal(day.water.glasses, 6);
        // 30 minutes of an easy walk at the restored 70 kg, as POST /workouts would store it.
        const w = (await to.send("GET", "/workouts?from=2026-12-21&to=2026-12-21")).json.data.items[0];
        const original = (await from.send("GET", "/workouts?from=2026-12-21&to=2026-12-21")).json.data.items[0];
        assert.equal(w.kcalBurned, original.kcalBurned);
        assert.equal(w.weightDayUsed, "2026-12-20");
        // The account's own email, name and zone are untouched.
        assert.equal((await to.send("GET", "/me")).json.data.user.email, to.email);

        resetUserLimits(to.id);
        const again = await restore(to, file);
        assert.equal(again.status, 200);
        assert.deepEqual(again.json.data.added, { meals: 0, workouts: 0, weights: 0, water: 0, usualMeals: 0, myFoods: 0, myExercises: 0, routines: 0, goals: false, nutrientTargets: false });
        assert.deepEqual(again.json.data.skipped, { meals: 2, workouts: 1, weights: 1, water: 2, usualMeals: 1, myFoods: 1, myExercises: 0, routines: 0 });
        assert.deepEqual(await counts(to.id), { meals: 2, workouts: 1, weights: 1, water: 2, usualMeals: 1, myFoods: 1 });
    });

    it("never changes what the account has: its weights, water, goals, usual meals and figures win", async () => {
        const from = await filled("merge-from");
        const file = await exportOf(from);
        const to = await api.user("merge-to");
        await to.send("PUT", "/goals", { kcalTarget: 1800, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null });
        await to.send("PUT", "/weights/2026-12-20", { weightG: 80_000 });
        await to.send("PUT", "/water/2026-12-21", { glasses: 1 });
        await to.send("PUT", "/my-foods/poha", { label: "Poha", unit: "bowl", kcalPerUnit: 200 });
        await to.send("POST", "/usual-meals", { name: "office LUNCH", items: [roti] });
        resetUserLimits(to.id);
        const r = await restore(to, file);
        assert.equal(r.status, 200, r.text);
        assert.deepEqual(r.json.data.added, { meals: 2, workouts: 1, weights: 0, water: 1, usualMeals: 0, myFoods: 0, myExercises: 0, routines: 0, goals: false, nutrientTargets: false });
        assert.deepEqual(r.json.data.skipped, { meals: 0, workouts: 0, weights: 1, water: 1, usualMeals: 1, myFoods: 1, myExercises: 0, routines: 0 });
        const day = (await to.send("GET", "/day?date=2026-12-21")).json.data;
        assert.deepEqual([day.water.glasses, day.kcal.target, day.weight.latestG], [1, 1800, 80_000]);
        const mine = (await to.send("GET", "/my-foods")).json.data.items;
        assert.deepEqual(mine.map((f: { unit: string }) => f.unit), ["bowl"]);
        // The workout's estimate uses the account's own weight for that day, which won.
        const w = (await to.send("GET", "/workouts?from=2026-12-21&to=2026-12-21")).json.data.items[0];
        assert.equal(w.weightGUsed, 80_000);
    });

    it("one bad entry refuses the whole file and writes nothing", async () => {
        const from = await filled("bad-from");
        const file = await exportOf(from);
        file.meals[1].items[0].kcal = 6000;
        file.weights.push({ day: "2026-12-22", weightG: 5 });
        file.workouts.push({ clientId: cid(), at: "2026-12-22T10:00:00Z", kind: "sport", minutes: 30, effort: "easy" });
        const to = await api.user("bad-to");
        const r = await restore(to, file);
        assert.deepEqual([r.status, r.json.code, r.json.message], [400, "invalid_input", "3 entries in this file aren't valid, so nothing was added"]);
        assert.deepEqual(r.json.issues.map((i: { path: string }) => i.path), ["meals.1", "workouts.1", "weights.1"]);
        assert.deepEqual(await counts(to.id), { meals: 0, workouts: 0, weights: 0, water: 0, usualMeals: 0, myFoods: 0 });
        const me = (await to.send("GET", "/me")).json.data.user;
        assert.equal(me.goals.kcalTarget, null);
        resetUserLimits(to.id);
        const one = await restore(to, { ...file, meals: [], workouts: [], weights: [{ day: "2999-01-01", weightG: 70_000 }] });
        assert.equal(one.json.message, "1 entry in this file isn't valid, so nothing was added");
    });

    it("tells another app's backup and a strange file apart, and reads a 0.1.x export", async () => {
        const u = await api.user("kinds");
        const sns = { version: 1, exportedAt: "2026-12-28T10:00:00.000Z", accounts: [], categories: [], transactions: [{ amount: 100 }], budgets: [], bills: [], goals: [] };
        const r1 = await restore(u, sns);
        assert.deepEqual([r1.status, r1.json.message], [400, "That's a Save n Spend backup, not a Snack n Sweat export"]);
        const r2 = await restore(u, { hello: "world" });
        assert.deepEqual([r2.status, r2.json.message], [400, "That file isn't a Snack n Sweat export"]);
        const r3 = await restore(u, { app: "snack-n-sweat", version: 2, exportedAt: "2027-01-01T00:00:00Z", meals: [] });
        assert.deepEqual([r3.status, r3.json.message], [400, "That export is from a newer Snack n Sweat. Update the app, then restore it"]);
        const r4 = await restore(u, { app: "snack-n-sweat", version: 1, exportedAt: "2027-01-01T00:00:00Z", meals: "lots" });
        assert.equal(r4.json.message, "That file isn't a Snack n Sweat export");
        resetUserLimits(u.id);
        // A file from 0.1.x: no `app` or `version`.
        const from = await filled("old-from");
        const { app: _a, version: _v, ...old } = await exportOf(from);
        const r5 = await restore(u, old);
        assert.equal(r5.status, 200, r5.text);
        assert.equal(r5.json.data.added.meals, 2);
        for (const m of [r1, r2, r3].map((r) => r.json.message)) assert.deepEqual(styleProblems(m), [], m);
    });

    it("keeps the caps: a file that would put more than 50 meals on a day is refused whole", async () => {
        const u = await api.user("restore-caps");
        await u.send("POST", "/meals", { clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", parser: "rules", items: [roti] });
        const meals = Array.from({ length: 50 }, () => ({ clientId: cid(), eatenAt: "2026-12-20T07:00:00Z", slot: "snack", parser: "rules", text: null, items: [roti] }));
        resetUserLimits(u.id);
        const r = await restore(u, { app: "snack-n-sweat", version: 1, exportedAt: "2026-12-28T10:00:00Z", meals });
        assert.deepEqual([r.status, r.json.code, r.json.message], [409, "limit_reached", "You can log up to 50 meals a day, so nothing was added"]);
        assert.equal((await counts(u.id)).meals, 1);
    });

    it("takes a 3 MB file, refuses an 11 MB one with 413, and five restores an hour", async () => {
        const u = await api.user("restore-big");
        const long = "x".repeat(300);
        const item = (i: number) => ({ name: `dish number ${i} with a long name to make the file heavy`.slice(0, 80), foodId: null, source: "guess", qty: 1, unit: "plate", grams: 200, kcal: 100 });
        // 1,200 meals over 40 days (30 a day), each with 20 items and 300 characters of text.
        const meals = Array.from({ length: 1200 }, (_, i) => ({
            clientId: cid(), eatenAt: new Date(Date.UTC(2026, 10, 1 + Math.floor(i / 30), 6)).toISOString(), slot: "lunch", parser: "rules", text: long, items: Array.from({ length: 20 }, (_, j) => item(j)),
        }));
        const file = { app: "snack-n-sweat", version: 1, exportedAt: "2026-12-28T10:00:00Z", meals };
        const size = Buffer.byteLength(JSON.stringify(file));
        assert.ok(size > 3_000_000 && size < 10_000_000, String(size));
        const r = await restore(u, file);
        assert.equal(r.status, 200, r.text.slice(0, 300));
        assert.equal(r.json.data.added.meals, 1200);
        const huge = await restore(u, { app: "snack-n-sweat", version: 1, exportedAt: "2026-12-28T10:00:00Z", meals: [], pad: "y".repeat(11 * 1024 * 1024) });
        assert.deepEqual([huge.status, huge.json.code], [413, "body_too_large"]);
        // Other routes keep their 1 MB limit.
        const other = await u.send("PATCH", "/me", { name: "z".repeat(1_100_000) });
        assert.equal(other.status, 413);

        resetUserLimits(u.id);
        for (let i = 0; i < 5; i++) assert.equal((await restore(u, { hello: i })).status, 400);
        const sixth = await restore(u, { hello: 6 });
        assert.equal(sixth.status, 429);
        assert.ok(sixth.headers.get("retry-after"));
        resetUserLimits(u.id);
    });

    it("reads no body before the sign-in: a stranger's 9 MB is refused unread, a signed-in one is read at 10 MB on every spelling of the path", async () => {
        const url = (path: string) => `${api.base}/snw/api/v1${path}`;
        // Not JSON at all: if the body were parsed before the sign-in, this would be 400 invalid_json.
        const junk = "{".repeat(9 * 1024 * 1024);
        for (const path of ["/restore", "/restore/", "/RESTORE"]) {
            const r = await fetch(url(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: junk });
            assert.deepEqual([path, r.status, ((await r.json()) as { code: string }).code], [path, 401, "unauthenticated"]);
        }
        const tooBig = await fetch(url("/restore"), { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer nope" }, body: "y".repeat(11 * 1024 * 1024) });
        assert.equal(tooBig.status, 401);

        // Headers that promise 9 MB and only a few bytes of it: answered without waiting for the rest.
        const answer = await new Promise<number>((resolve, reject) => {
            const req = request(url("/restore"), { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": String(9 * 1024 * 1024) } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); req.destroy(); });
            req.on("error", (e) => (e.message.includes("socket hang up") ? undefined : reject(e)));
            req.write("{\"app\":");
            setTimeout(() => reject(new Error("the server waited for the body")), 3000).unref();
        });
        assert.equal(answer, 401);

        const u = await api.user("restore-paths");
        const long = "x".repeat(300);
        const item = { name: "a dish with a long enough name to make the file heavy", foodId: null, source: "guess", qty: 1, unit: "plate", grams: 200, kcal: 100 };
        const meals = Array.from({ length: 600 }, (_, i) => ({
            clientId: cid(), eatenAt: new Date(Date.UTC(2026, 10, 1 + Math.floor(i / 30), 6)).toISOString(), slot: "lunch", parser: "rules", text: long, items: Array.from({ length: 20 }, () => item),
        }));
        const file = { app: "snack-n-sweat", version: 1, exportedAt: "2026-12-28T10:00:00Z", meals };
        assert.ok(Buffer.byteLength(JSON.stringify(file)) > 1_500_000);
        for (const path of ["/restore/", "/RESTORE"]) {
            const r = await u.send("POST", path, file);
            assert.equal(r.status, 200, `${path} ${r.text.slice(0, 200)}`);
        }
        assert.equal((await counts(u.id)).meals, 600);
        const bad = await fetch(url("/restore"), { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${u.accessToken}` }, body: "{" });
        assert.deepEqual([bad.status, ((await bad.json()) as { code: string }).code], [400, "invalid_json"]);
        resetUserLimits(u.id);
    });

    it("a replay with the same key gets the first answer; nothing from the file reaches the log", async () => {
        const from = await filled("replay-from");
        const file = await exportOf(from);
        const to = await api.user("replay-to");
        const first = await restore(to, file, { "Idempotency-Key": "restore-key-1" });
        const second = await restore(to, file, { "Idempotency-Key": "restore-key-1" });
        assert.equal(second.headers.get("idempotent-replayed"), "true");
        assert.deepEqual(second.json, first.json);
        assert.equal(first.json.data.added.meals, 2);
        const logs = await api.db().collection("snw_requestlogs").find({ userId: new Types.ObjectId(to.id) }).toArray();
        assert.ok(logs.length > 0);
        assert.doesNotMatch(JSON.stringify(logs), /two rotis|Office lunch|Poha/);
        resetUserLimits(to.id);
    });

    it("needs a sign-in and the current notice", async () => {
        const anon = await api.send("POST", "/restore", { app: "snack-n-sweat" });
        assert.equal(anon.status, 401);
        const u = await api.user("restore-notice");
        await api.db().collection("snw_users").updateOne({ _id: new Types.ObjectId(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        const r = await restore(u, { app: "snack-n-sweat", version: 1, exportedAt: "2026-12-28T10:00:00Z", meals: [] });
        assert.deepEqual([r.status, r.json.code], [403, "consent_update_required"]);
    });
});
