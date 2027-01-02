import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);
const cid = () => `c-${randomBytes(6).toString("hex")}`;

const roti = { name: "roti", foodId: "fdc:100", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 240 };
const dal = { name: "dal makhani", foodId: "recipe:dal-makhani", source: "recipe", qty: 1, unit: "katori", grams: 150, kcal: 330 };
const guess = { name: "mystery sweet", foodId: null, source: "guess", qty: 1, unit: "piece", grams: 50, kcal: 180 };
/** 25 Dec 2026, 00:30 in Kolkata, which is still 24 Dec in UTC. */
const lateNight = "2026-12-24T19:00:00.000Z";
const meal = (extra: Record<string, unknown> = {}) => ({ clientId: cid(), eatenAt: lateNight, slot: "dinner", text: "2 rotis with dal makhani", parser: "rules", items: [roti, dal], ...extra });

const post = (u: TestUser, body: Record<string, unknown>, headers?: Record<string, string>) => u.send("POST", "/meals", body, headers);

describe("meals", () => {
    it("saves a meal with the day cut in the user's zone and the total worked out by the server", async () => {
        const u = await api.user("meal");
        const r = await post(u, meal({ kcal: 1 }));
        assert.deepEqual([r.status, r.json.code], [400, "invalid_input"], "a client total is refused, not trusted");
        const ok = await post(u, meal());
        assert.equal(ok.status, 201, ok.text);
        const m = ok.json.data.meal;
        assert.equal(m.day, "2026-12-25");
        assert.equal(m.kcal, 570);
        // The fixture's kcal isn't the table's for these grams, so the server takes it as typed by hand.
        assert.deepEqual(m.items[1], { ...dal, nutrients: { untracked: "edited" } });
        assert.deepEqual(Object.keys(m).sort(), ["_id", "clientId", "createdAt", "day", "eatenAt", "items", "kcal", "nutrients", "parser", "slot", "text", "updatedAt"]);
        await u.send("PATCH", "/me", { timeZone: "UTC" });
        const utc = await post(u, meal());
        assert.equal(utc.json.data.meal.day, "2026-12-24");
    });

    it("refuses the caps and bad items with plain messages", async () => {
        const u = await api.user("caps");
        const cases: [Record<string, unknown>, string][] = [
            [meal({ items: Array.from({ length: 21 }, () => roti) }), "A meal can have up to 20 items"],
            [meal({ items: [] }), "Add at least one item"],
            [meal({ items: [{ ...roti, kcal: 5001 }] }), "An item can be at most 5,000 kcal"],
            [meal({ items: [{ ...roti, kcal: 4000 }, { ...dal, kcal: 4000 }, { ...guess, kcal: 2500 }] }), "A meal can be at most 10,000 kcal"],
            [meal({ text: "x".repeat(301) }), "What you ate can be at most 300 characters"],
            [meal({ items: [{ ...roti, userId: "x" }] }), "This request had something the server didn't expect. Please update the app"],
            [meal({ items: [{ ...roti, grams: 0 }] }), "An item's grams is too small"],
            [meal({ items: [{ ...roti, qty: 150 }] }), "An item's quantity can be at most 100"],
            [meal({ items: [{ ...roti, qty: 5001, unit: "g", grams: 5000 }] }), "An item's quantity is too big"],
            [meal({ slot: "brunch" }), "Meal isn't one of the options"],
            [meal({ eatenAt: "yesterday" }), "When you ate isn't valid"],
            [meal({ eatenAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }), "That's more than a day ahead"],
            [meal({ clientId: "short" }), "The entry's id isn't valid. Please update the app"],
            [meal({ userId: new Types.ObjectId().toHexString() }), "This request had something the server didn't expect. Please update the app"],
        ];
        for (const [body, message] of cases) {
            const r = await post(u, body);
            assert.deepEqual([r.status, r.json.message], [400, message], message);
        }
        resetUserLimits(u.id);
    });

    it("takes a weight or volume as the quantity: 150 g muesli with 150 ml milk (SNW-226)", async () => {
        const u = await api.user("grams");
        const items = [
            { name: "muesli", foodId: "fdc:169075", source: "usda", qty: 150, unit: "g", grams: 150, kcal: 528 },
            { name: "milk", foodId: "fdc:2705385", source: "usda", qty: 1000, unit: "ml", grams: 1000, kcal: 610 },
        ];
        const r = await post(u, meal({ text: "150gm of high protein museli with 1 litre milk", items }));
        assert.equal(r.status, 201, r.text);
        assert.deepEqual(r.json.data.meal.items.map((i: { qty: number; unit: string }) => [i.qty, i.unit]), [[150, "g"], [1000, "ml"]]);
        resetUserLimits(u.id);
    });

    it("refuses a repeated clientId, and replays a repeated Idempotency-Key", async () => {
        const u = await api.user("dupe");
        const body = meal();
        const first = await post(u, body, { "Idempotency-Key": "meal-1" });
        const replay = await post(u, body, { "Idempotency-Key": "meal-1" });
        assert.equal(replay.headers.get("idempotent-replayed"), "true");
        assert.equal(replay.text, first.text);
        const dupe = await post(u, body);
        assert.deepEqual([dupe.status, dupe.json.code], [409, "duplicate"]);
        assert.equal(await api.db().collection("snw_meals").countDocuments({ userId: oid(u.id) }), 1);
    });

    it("caps meals at 50 a day", async () => {
        const u = await api.user("fifty");
        // Fifty rows straight in: through the API they would trip the per-user write limit first.
        await api.db().collection("snw_meals").insertMany(Array.from({ length: 50 }, (_, i) => ({ userId: oid(u.id), day: "2026-12-25", clientId: `seed-${i}-xxxx`, kcal: 1, items: [] })));
        const r = await post(u, meal());
        assert.deepEqual([r.status, r.json.code, r.json.message], [409, "limit_reached", "You can log up to 50 meals a day"]);
        assert.equal((await post(u, meal({ eatenAt: "2026-12-25T19:00:00.000Z" }))).status, 201, "another day is fine");
    });

    it("lists a range newest first in pages, and refuses a range over 92 days", async () => {
        const u = await api.user("list");
        for (const eatenAt of ["2026-12-01T06:00:00Z", "2026-12-10T06:00:00Z", "2026-12-10T14:00:00Z", "2026-12-20T06:00:00Z"]) await post(u, meal({ eatenAt }));
        const r = await u.send("GET", "/meals?from=2026-12-05&to=2026-12-31&limit=2");
        assert.equal(r.status, 200, r.text);
        assert.deepEqual([r.json.data.total, r.json.data.hasNextPage, r.json.data.page, r.json.data.limit], [3, true, 1, 2]);
        assert.deepEqual(r.json.data.items.map((m: { day: string }) => m.day), ["2026-12-20", "2026-12-10"]);
        const p2 = await u.send("GET", "/meals?from=2026-12-05&to=2026-12-31&limit=2&page=2");
        assert.deepEqual([p2.json.data.items.length, p2.json.data.hasNextPage], [1, false]);
        assert.equal((await u.send("GET", "/meals?from=2026-01-01&to=2026-12-31")).json.message, "Pick at most 92 days");
        assert.equal((await u.send("GET", "/meals?from=2026-12-31&to=2026-12-01")).status, 400);
        assert.equal((await u.send("GET", "/meals?from=2026-02-30&to=2026-03-01")).json.message, "That date isn't valid");
        assert.equal((await u.send("GET", "/meals")).status, 400);
    });

    it("edits and deletes only the user's own meals", async () => {
        const u = await api.user("own");
        const other = await api.user("other");
        const mine = (await post(u, meal())).json.data.meal;
        const theirs = (await post(other, meal())).json.data.meal;
        const edit = await u.send("PATCH", `/meals/${mine._id}`, { items: [guess], slot: "snack" });
        assert.deepEqual([edit.status, edit.json.data.meal.kcal, edit.json.data.meal.slot, edit.json.data.meal.clientId], [200, 180, "snack", mine.clientId]);
        const moved = await u.send("PATCH", `/meals/${mine._id}`, { eatenAt: "2026-12-26T05:00:00Z" });
        assert.equal(moved.json.data.meal.day, "2026-12-26");
        assert.equal((await u.send("PATCH", `/meals/${mine._id}`, { clientId: cid() })).status, 400, "clientId can't change");
        for (const [method, body] of [["PATCH", { slot: "lunch" }], ["DELETE", undefined]] as const) {
            const r = await u.send(method, `/meals/${theirs._id}`, body);
            assert.deepEqual([r.status, r.json.code, r.json.message], [404, "not_found", "That meal doesn't exist any more"], method);
        }
        assert.equal((await u.send("DELETE", `/meals/not-an-id`)).status, 404);
        assert.equal((await other.send("GET", "/meals?from=2026-12-01&to=2026-12-31")).json.data.items[0].slot, "dinner", "theirs unchanged");
        const del = await u.send("DELETE", `/meals/${mine._id}`);
        assert.deepEqual([del.status, del.text], [204, ""]);
        assert.equal((await u.send("DELETE", `/meals/${mine._id}`)).status, 404);
    });
});

describe("usual meals", () => {
    it("saves from items or from a logged meal, counts uses, and stays the user's own", async () => {
        const u = await api.user("usual");
        const other = await api.user("usual-other");
        const fromItems = await u.send("POST", "/usual-meals", { name: "Office lunch", items: [roti, dal] });
        assert.equal(fromItems.status, 201, fromItems.text);
        assert.deepEqual([fromItems.json.data.usualMeal.kcal, fromItems.json.data.usualMeal.uses, fromItems.json.data.usualMeal.lastUsedAt], [570, 0, null]);
        const logged = (await post(u, meal({ slot: "breakfast", items: [guess] }))).json.data.meal;
        const fromMeal = await u.send("POST", "/usual-meals", { fromMealId: logged._id });
        assert.deepEqual([fromMeal.status, fromMeal.json.data.usualMeal.name, fromMeal.json.data.usualMeal.kcal], [201, "Usual breakfast", 180]);
        const theirMeal = (await post(other, meal())).json.data.meal;
        const steal = await u.send("POST", "/usual-meals", { fromMealId: theirMeal._id });
        assert.deepEqual([steal.status, steal.json.code], [400, "invalid_reference"]);
        assert.equal((await u.send("POST", "/usual-meals", { name: "x", items: [roti], fromMealId: logged._id })).status, 400, "one shape or the other");

        const id = fromItems.json.data.usualMeal._id;
        await post(u, meal({ parser: "usual", usualMealId: id }));
        const list = await u.send("GET", "/usual-meals");
        assert.deepEqual(list.json.data.items.map((m: { name: string; uses: number }) => [m.name, m.uses]), [["Office lunch", 1], ["Usual breakfast", 0]]);
        const theirUsual = (await other.send("POST", "/usual-meals", { name: "Theirs", items: [roti] })).json.data.usualMeal;
        const wrongUse = await post(u, meal({ usualMealId: theirUsual._id }));
        assert.deepEqual([wrongUse.status, wrongUse.json.code], [400, "invalid_reference"]);
        assert.equal((await u.send("DELETE", `/usual-meals/${theirUsual._id}`)).status, 404);
        assert.equal((await u.send("DELETE", `/usual-meals/${id}`)).status, 204);
        assert.equal((await other.send("GET", "/usual-meals")).json.data.items.length, 1);
    });

    it("caps usual meals at 30", async () => {
        const u = await api.user("usual-cap");
        await api.db().collection("snw_usualmeals").insertMany(Array.from({ length: 30 }, (_, i) => ({ userId: oid(u.id), name: `u${i}`, items: [], kcal: 0, uses: 0, lastUsedAt: null })));
        const r = await u.send("POST", "/usual-meals", { name: "One more", items: [roti] });
        assert.deepEqual([r.status, r.json.code, r.json.message], [409, "limit_reached", "You can keep up to 30 usual meals"]);
    });
});

describe("own figures", () => {
    it("puts by dish key, replaces on a second put, lists and deletes the user's own", async () => {
        const u = await api.user("mine");
        const other = await api.user("mine-other");
        const r = await u.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", grams: 180, kcalPerUnit: 270 });
        assert.equal(r.status, 200, r.text);
        assert.deepEqual([r.json.data.myFood.key, r.json.data.myFood.kcalPerUnit], ["poha", 270]);
        await u.send("PUT", "/my-foods/poha", { label: "Poha", unit: "plate", kcalPerUnit: 250 });
        await u.send("PUT", `/my-foods/${encodeURIComponent("masala dosa")}`, { label: "Masala dosa", unit: "piece", kcalPerUnit: 390 });
        const list = await u.send("GET", "/my-foods");
        assert.deepEqual(list.json.data.items.map((f: { key: string; kcalPerUnit: number; grams: number | null }) => [f.key, f.kcalPerUnit, f.grams]), [["masala dosa", 390, null], ["poha", 250, null]]);
        assert.equal((await other.send("GET", "/my-foods")).json.data.items.length, 0);
        assert.equal((await other.send("DELETE", "/my-foods/poha")).status, 404, "another user's key is theirs alone");
        assert.equal((await u.send("PUT", "/my-foods/Poha", { label: "x", unit: "plate", kcalPerUnit: 1 })).status, 404, "keys are lower case");
        assert.equal((await u.send("PUT", "/my-foods/poha", { label: "x", unit: "plate", kcalPerUnit: 6000 })).status, 400);
        assert.equal((await u.send("DELETE", "/my-foods/poha")).status, 204);
        const logged = await api.db().collection("snw_requestlogs").find({ userId: oid(u.id), route: /my-foods/ }).toArray();
        assert.ok(logged.length > 0 && logged.every((l) => !/poha|masala/.test(l.route)), "dish names stay out of the log");
    });

    it("caps own figures at 500, but replacing one is still fine", async () => {
        const u = await api.user("mine-cap");
        await api.db().collection("snw_myfoods").insertMany(Array.from({ length: 500 }, (_, i) => ({ userId: oid(u.id), key: `dish ${i}`, label: `Dish ${i}`, unit: "piece", grams: null, kcalPerUnit: 1 })));
        const r = await u.send("PUT", "/my-foods/new-dish", { label: "New", unit: "piece", kcalPerUnit: 100 });
        assert.deepEqual([r.status, r.json.code], [409, "limit_reached"]);
        assert.equal((await u.send("PUT", `/my-foods/${encodeURIComponent("dish 7")}`, { label: "Dish 7", unit: "piece", kcalPerUnit: 120 })).status, 200);
    });
});

describe("per-user limits", () => {
    it("allows 30 writes a minute per user, then 429, without touching another user", async () => {
        const u = await api.user("limit");
        const other = await api.user("limit-other");
        let last;
        for (let i = 0; i < 31; i += 1) last = await u.send("DELETE", `/meals/${new Types.ObjectId().toHexString()}`);
        assert.deepEqual([last!.status, last!.json.code], [429, "rate_limited"]);
        assert.ok(Number(last!.headers.get("retry-after")) > 0);
        assert.equal((await u.send("GET", "/usual-meals")).status, 200, "reads are counted apart");
        assert.equal((await post(other, meal())).status, 201);
        resetUserLimits(u.id);
    });

    it("keeps data routes behind sign-in and the current notice", async () => {
        assert.equal((await api.send("GET", "/meals?from=2026-12-01&to=2026-12-02")).status, 401);
        const u = await api.user("meal-notice");
        await api.db().collection("snw_users").updateOne({ _id: oid(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        const r = await post(u, meal());
        assert.deepEqual([r.status, r.json.code], [403, "consent_update_required"]);
    });
});
