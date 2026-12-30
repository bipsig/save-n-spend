import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import type { FoodTable } from "@snack-n-sweat/types";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { FOOD_TABLE_FILE } from "../../src/data/foodTable";
import { NUTRIENT_KEYS } from "../../src/data/nutrients";
import { CSV_FOOTER, NUTRIENT_COLUMNS } from "../../src/services/exportService";

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);
const cid = () => `n-${randomBytes(6).toString("hex")}`;
const table = JSON.parse(fs.readFileSync(FOOD_TABLE_FILE, "utf8")) as FoodTable;
const per100 = (id: string) => table.foods.find((f) => f.id === id)!;

// The table's own figures: roti is 299 kcal per 100 g, so 2 rotis (80 g) are 239 kcal.
const roti = { name: "roti", foodId: "fdc:2707713", source: "usda", qty: 2, unit: "piece", grams: 80, kcal: 239 };
const dal = { name: "dal makhani", foodId: "recipe:dal-makhani", source: "recipe", qty: 1, unit: "katori", grams: 150, kcal: 195 };
const pickle = { name: "mango pickle", foodId: "recipe:mango-pickle", source: "recipe", qty: 1, unit: "spoon", grams: 15, kcal: 44 };
const guess = { name: "mystery sweet", foodId: null, source: "guess", qty: 1, unit: "piece", grams: 50, kcal: 180 };
const edited = { ...roti, kcal: 300 };
const meal = (items: unknown[], extra: Record<string, unknown> = {}) => ({ clientId: cid(), eatenAt: "2026-12-20T06:00:00Z", slot: "lunch", text: null, parser: "rules", items, ...extra });

/** One CSV line's cells, as a spreadsheet reads them (RFC 4180 quotes). */
const csvCells = (line: string): string[] => {
    const cells = [""];
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
        const c = line[i];
        if (quoted && c === '"' && line[i + 1] === '"') { cells[cells.length - 1] += '"'; i += 1; }
        else if (c === '"') quoted = !quoted;
        else if (c === "," && !quoted) cells.push("");
        else cells[cells.length - 1] += c;
    }
    return cells;
};

const stored = async (u: TestUser) => api.db().collection("snw_meals").find({ userId: oid(u.id) }).sort({ eatenAt: 1, _id: 1 }).toArray();

describe("meal nutrients", () => {
    it("works out each item's nutrients and the meal's from the table, and stores them", async () => {
        const u = await api.user("nutr-post");
        const r = await u.send("POST", "/meals", meal([roti, dal]));
        assert.equal(r.status, 201, r.text);
        const m = r.json.data.meal;
        const p = (id: string) => per100(id).n![0] as number;
        assert.equal(m.items[0].nutrients.n.prot, Math.round(p("fdc:2707713") * 800));
        assert.equal(m.items[1].nutrients.n.prot, Math.round(p("recipe:dal-makhani") * 1500));
        assert.equal(m.nutrients.n.prot, m.items[0].nutrients.n.prot + m.items[1].nutrients.n.prot);
        assert.deepEqual(Object.keys(m.nutrients.n).sort(), [...NUTRIENT_KEYS].sort());
        assert.deepEqual(m.nutrients.miss, {});
        const [doc] = await stored(u);
        assert.equal(doc.nutrients.v, 2);
        assert.deepEqual(doc.nutrients.n, m.nutrients.n);
        assert.deepEqual(doc.items[0].nutrients.n, m.items[0].nutrients.n);
        assert.equal(doc.nutrients.miss, undefined, "an empty miss isn't stored");
    });

    it("leaves a rough guess and a hand-edited item not tracked, and counts them per nutrient", async () => {
        const u = await api.user("nutr-untracked");
        const m = (await u.send("POST", "/meals", meal([roti, guess, edited, pickle]))).json.data.meal;
        assert.deepEqual(m.items.map((i: { nutrients: { untracked?: string } }) => i.nutrients.untracked ?? "tracked"), ["tracked", "guess", "edited", "tracked"]);
        assert.equal(m.items[1].nutrients.n, undefined);
        assert.equal(m.nutrients.miss.prot, 2);
        assert.equal(m.nutrients.miss.mufa, 3, "the pickle's recipe has no fat types");
        assert.equal(m.nutrients.n.mufa, m.items[0].nutrients.n.mufa);
        assert.equal(m.kcal, 239 + 180 + 300 + 44, "kcal is still the items' sum, edited or not");

        const all = (await u.send("POST", "/meals", meal([guess, edited]))).json.data.meal;
        assert.deepEqual(all.nutrients.n, {});
        assert.deepEqual(all.nutrients.miss, Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 2])));
    });

    it("refuses nutrients sent by the phone, on an item or on the meal", async () => {
        const u = await api.user("nutr-refuse");
        for (const body of [meal([{ ...roti, nutrients: { n: { prot: 1 } } }]), meal([roti], { nutrients: { n: { prot: 1 } } })]) {
            const r = await u.send("POST", "/meals", body);
            assert.deepEqual([r.status, r.json.code], [400, "invalid_input"]);
        }
        const ok = (await u.send("POST", "/meals", meal([roti]))).json.data.meal;
        const patch = await u.send("PATCH", `/meals/${ok._id}`, { items: [{ ...roti, nutrients: { n: { prot: 1 } } }] });
        assert.deepEqual([patch.status, patch.json.code], [400, "invalid_input"]);
    });

    it("works them out again on a PATCH with items, keeps them on one without, and tracks an old meal once its items are saved", async () => {
        const u = await api.user("nutr-patch");
        const m = (await u.send("POST", "/meals", meal([roti]))).json.data.meal;
        const kept = (await u.send("PATCH", `/meals/${m._id}`, { slot: "dinner" })).json.data.meal;
        assert.deepEqual(kept.nutrients, m.nutrients);
        const changed = (await u.send("PATCH", `/meals/${m._id}`, { items: [roti, guess] })).json.data.meal;
        assert.equal(changed.nutrients.n.prot, m.nutrients.n.prot);
        assert.equal(changed.nutrients.miss.prot, 1);
        assert.equal(changed.items[1].nutrients.untracked, "guess");

        // A meal saved before nutrients, as the old server wrote it: no route can make one now.
        const { insertedId } = await api.db().collection("snw_meals").insertOne({
            userId: oid(u.id), day: "2026-12-19", eatenAt: new Date("2026-12-19T06:00:00Z"), slot: "lunch", text: null, parser: "rules",
            items: [roti], kcal: 239, clientId: cid(), createdAt: new Date(), updatedAt: new Date(),
        });
        const old = (await u.send("GET", "/day?date=2026-12-19")).json.data;
        assert.equal(old.meals[0].nutrients, null);
        assert.equal(old.meals[0].items[0].nutrients, null);
        assert.deepEqual([old.nutrients.meals, old.nutrients.trackedMeals, old.nutrients.miss.prot, old.nutrients.n.prot], [1, 0, 1, undefined]);
        const saved = (await u.send("PATCH", `/meals/${insertedId}`, { items: [roti] })).json.data.meal;
        assert.equal(saved.nutrients.n.prot, m.nutrients.n.prot);
    });

    it("keeps no nutrients on a usual meal made from a logged one, and works them out when it's logged", async () => {
        const u = await api.user("nutr-usual");
        const m = (await u.send("POST", "/meals", meal([roti]))).json.data.meal;
        const usual = (await u.send("POST", "/usual-meals", { fromMealId: m._id })).json.data.usualMeal;
        assert.equal(usual.items[0].nutrients, undefined);
        const doc = await api.db().collection("snw_usualmeals").findOne({ userId: oid(u.id) });
        assert.equal(doc!.items[0].nutrients, undefined);
        const logged = (await u.send("POST", "/meals", meal(usual.items, { parser: "usual", usualMealId: usual._id }))).json.data.meal;
        assert.deepEqual(logged.nutrients, m.nutrients);
    });

    it("ignores a restored file's nutrients and works its own out", async () => {
        const u = await api.user("nutr-restore");
        const planted = { ...roti, nutrients: { n: { prot: 999_999_999 } } };
        const file = { app: "snack-n-sweat", version: 1, exportedAt: new Date().toISOString(), meals: [{ ...meal([planted, guess]), kcal: 1, nutrients: { n: { prot: 1 } } }] };
        const r = await u.send("POST", "/restore", file);
        assert.equal(r.status, 200, r.text);
        const [doc] = await stored(u);
        assert.equal(doc.nutrients.n.prot, Math.round((per100("fdc:2707713").n![0] as number) * 800));
        assert.equal(doc.items[1].nutrients.untracked, "guess");
        resetUserLimits(u.id);
    });
});

describe("GET /day and GET /nutrients/days", () => {
    it("sums a day's meals with what each lacks, the same in both, and shows no one else's meals", async () => {
        const u = await api.user("nutr-days");
        const other = await api.user("nutr-days-other");
        await other.send("POST", "/meals", meal([roti, roti]));
        await u.send("POST", "/meals", meal([roti]));
        await u.send("POST", "/meals", meal([dal, guess], { eatenAt: "2026-12-20T14:00:00Z" }));
        await u.send("POST", "/meals", meal([pickle], { eatenAt: "2026-12-22T14:00:00Z" }));
        await api.db().collection("snw_meals").insertOne({
            userId: oid(u.id), day: "2026-12-22", eatenAt: new Date("2026-12-22T04:00:00Z"), slot: "breakfast", text: null, parser: "rules",
            items: [roti], kcal: 239, clientId: cid(), createdAt: new Date(), updatedAt: new Date(),
        });

        const day = (await u.send("GET", "/day?date=2026-12-20")).json.data.nutrients;
        assert.deepEqual([day.meals, day.trackedMeals], [2, 2]);
        assert.equal(day.miss.prot, 1, "the guess leaves its meal partly tracked");
        assert.deepEqual(day.targets, {});

        const r = await u.send("GET", "/nutrients/days?from=2026-12-01&to=2026-12-31");
        assert.equal(r.status, 200, r.text);
        const { days, targets } = r.json.data;
        assert.deepEqual(targets, {});
        assert.deepEqual(days.map((d: { day: string }) => d.day), ["2026-12-20", "2026-12-22"]);
        assert.deepEqual(days[0], { day: "2026-12-20", n: day.n, miss: day.miss, meals: 2, untrackedMeals: 0 });
        const d22 = (await u.send("GET", "/day?date=2026-12-22")).json.data.nutrients;
        assert.deepEqual(days[1], { day: "2026-12-22", n: d22.n, miss: d22.miss, meals: 2, untrackedMeals: 1 });
        assert.equal(days[1].miss.prot, 1, "the meal from before nutrients");
        assert.equal(days[1].miss.mufa, 2);
        assert.equal(days[1].n.mufa, undefined, "nothing known is not 0");
        resetUserLimits(u.id);
    });

    it("reads a meal whose items an older server replaced as saved before nutrients, in the meal, GET /day and GET /nutrients/days", async () => {
        const u = await api.user("nutr-rollback");
        const m = (await u.send("POST", "/meals", meal([roti, dal]))).json.data.meal;
        assert.ok(m.nutrients.n.prot > m.items[0].nutrients.n.prot);
        // What the server from before nutrients does on PATCH { items: [roti] }: its $set replaces
        // the items, which it stores without nutrients, and never touches the meal's own figures.
        await api.db().collection("snw_meals").updateOne({ _id: oid(m._id) }, { $set: { items: [roti], kcal: 239, updatedAt: new Date() } });
        assert.ok((await stored(u))[0].nutrients.n.prot > 0, "the stale total is still stored");

        const day = (await u.send("GET", "/day?date=2026-12-20")).json.data;
        assert.equal(day.meals[0].kcal, 239);
        assert.equal(day.meals[0].nutrients, null);
        assert.equal(day.meals[0].items[0].nutrients, null);
        assert.deepEqual([day.nutrients.meals, day.nutrients.trackedMeals, day.nutrients.miss.prot, day.nutrients.n.prot], [1, 0, 1, undefined]);
        const range = (await u.send("GET", "/nutrients/days?from=2026-12-20&to=2026-12-20")).json.data.days;
        assert.deepEqual(range, [{ day: "2026-12-20", n: day.nutrients.n, miss: day.nutrients.miss, meals: 1, untrackedMeals: 1 }]);
        const list = (await u.send("GET", "/meals?from=2026-12-20&to=2026-12-20")).json.data.items;
        assert.deepEqual([list.length, list[0].nutrients], [1, null]);

        const again = (await u.send("PATCH", `/meals/${m._id}`, { items: [roti] })).json.data.meal;
        assert.equal(again.nutrients.n.prot, again.items[0].nutrients.n.prot, "saved on this server, it's tracked again");
        resetUserLimits(u.id);
    });

    it("gives the PDF report and the weekly review the same days GET /nutrients/days gives", async () => {
        const u = await api.user("nutr-report");
        await u.send("PUT", "/nutrient-targets", { prot: 60000 });
        await u.send("POST", "/meals", meal([roti]));
        await u.send("POST", "/meals", meal([dal, guess], { eatenAt: "2026-12-18T14:00:00Z" }));
        await u.send("POST", "/meals", meal([pickle], { eatenAt: "2026-12-16T05:00:00Z" }));
        await api.db().collection("snw_meals").insertOne({
            userId: oid(u.id), day: "2026-12-16", eatenAt: new Date("2026-12-16T04:00:00Z"), slot: "breakfast", text: null, parser: "rules",
            items: [roti], kcal: 239, clientId: cid(), createdAt: new Date(), updatedAt: new Date(),
        });
        const range = (await u.send("GET", "/nutrients/days?from=2026-12-14&to=2026-12-20")).json.data;
        assert.equal(range.days.length, 3);

        const r = await u.send("GET", "/export/report?from=2026-12-14&to=2026-12-20");
        assert.equal(r.status, 200, r.text);
        const report = r.json.data;
        assert.deepEqual(report.nutrientTargets, range.targets);
        assert.equal(report.days.length, 7, "every day of the range");
        for (const d of report.days) {
            const same = range.days.find((x: { day: string }) => x.day === d.day);
            assert.deepEqual(d.nutrients, same ? { n: same.n, miss: same.miss } : null, d.day);
        }

        const week = (await u.send("GET", "/review/week?start=2026-12-14")).json.data;
        assert.deepEqual(week.nutrients, range, "the review counts every day from its Monday");
        resetUserLimits(u.id);
    });

    it("lists the items that gave the most of a nutrient, named alike as one, and never a guess or another user's", async () => {
        const u = await api.user("nutr-top");
        const other = await api.user("nutr-top-other");
        for (let i = 0; i < 4; i++) await other.send("POST", "/meals", meal([{ ...dal, qty: 5, grams: 750, kcal: 975 }]));
        await u.send("POST", "/meals", meal([roti, dal]));
        await u.send("POST", "/meals", meal([{ ...roti, name: "Roti" }, pickle, guess], { eatenAt: "2026-12-19T14:00:00Z" }));
        await u.send("POST", "/meals", meal([edited], { eatenAt: "2026-12-18T14:00:00Z" }));
        await u.send("POST", "/meals", meal([dal], { eatenAt: "2026-11-30T14:00:00Z" }));
        const p = (id: string, grams: number) => Math.round((per100(id).n![0] as number) * grams * 10);

        const r = await u.send("GET", "/nutrients/top?key=prot&from=2026-12-01&to=2026-12-31");
        assert.equal(r.status, 200, r.text);
        const { items } = r.json.data;
        assert.ok(items.length <= 3);
        const rotiRow = items.find((i: { name: string }) => i.name.toLowerCase() === "roti");
        assert.deepEqual(rotiRow, { name: "roti", amount: 2 * p("fdc:2707713", 80), times: 2 }, "the edited roti adds nothing; the name is the latest eaten (20 Dec)");
        assert.deepEqual(items.find((i: { name: string }) => i.name === "dal makhani"), { name: "dal makhani", amount: p("recipe:dal-makhani", 150), times: 1 }, "November's dal is outside the range");
        assert.ok(!items.some((i: { name: string }) => i.name === guess.name));
        assert.deepEqual(items.map((i: { amount: number }) => i.amount), [...items.map((i: { amount: number }) => i.amount)].sort((a, b) => b - a), "most first");

        // Roti and pickle have a known 0 of cholesterol, so only the dal gave any; none of the three has caffeine.
        const chol = (await u.send("GET", "/nutrients/top?key=chol&from=2026-12-01&to=2026-12-31")).json.data.items;
        assert.deepEqual(chol.map((i: { name: string }) => i.name), ["dal makhani"], "an item that gave 0 isn't listed");
        assert.deepEqual((await u.send("GET", "/nutrients/top?key=caf&from=2026-12-01&to=2026-12-31")).json.data.items, [], "all zeros: no rows");

        for (const q of ["key=kcal&from=2026-12-01&to=2026-12-31", "key=prot&from=2026-01-01&to=2027-01-02", "key=prot&from=2026-12-02&to=2026-12-01", "from=2026-12-01&to=2026-12-02"]) {
            const bad = await u.send("GET", `/nutrients/top?${q}`);
            assert.deepEqual([bad.status, bad.json.code], [400, "invalid_input"], q);
        }
        assert.equal((await api.send("GET", "/nutrients/top?key=prot&from=2026-12-01&to=2026-12-02")).status, 401);
        resetUserLimits(u.id);
        resetUserLimits(other.id);
    });

    it("caps the range at 366 days and checks the dates", async () => {
        const u = await api.user("nutr-range");
        assert.equal((await u.send("GET", "/nutrients/days?from=2026-01-01&to=2027-01-01")).status, 200);
        for (const q of ["from=2026-01-01&to=2027-01-02", "from=2026-12-02&to=2026-12-01", "from=2026-12-01", "from=x&to=2026-12-01"]) {
            const r = await u.send("GET", `/nutrients/days?${q}`);
            assert.deepEqual([r.status, r.json.code], [400, "invalid_input"], q);
        }
        assert.equal((await api.send("GET", "/nutrients/days?from=2026-12-01&to=2026-12-02")).status, 401);
    });
});

describe("nutrients in the export", () => {
    it("writes the JSON file's nutrient header and the CSV's columns, blank where not tracked", async () => {
        const u = await api.user("nutr-export");
        await u.send("POST", "/meals", meal([roti, guess]));
        const json = (await u.send("GET", "/export")).json;
        assert.equal(json.nutrients.length, NUTRIENT_KEYS.length);
        assert.deepEqual(json.nutrients[0], { key: "prot", name: "Protein", unit: "g", tier: 1 });
        assert.match(json.nutrientsNote, /1\/1000/);
        assert.ok(json.meals[0].nutrients.n.prot > 0);
        assert.equal(json.meals[0].nutrients.miss.prot, 1, "the meal keeps its totals and what they lack");
        for (const i of json.meals[0].items) assert.ok(!("nutrients" in i), "items carry none, so the file stays small");
        assert.deepEqual(json.meals[0].items.map((i: { foodId: string | null; grams: number }) => [i.foodId, i.grams]), [[roti.foodId, roti.grams], [null, guess.grams]]);
        assert.match(json.nutrientsNote, /food and grams/);

        const csv = (await u.send("GET", "/export?format=csv")).text.split("\n");
        const head = csv[1].split(",");
        assert.deepEqual(head.slice(10), [...NUTRIENT_COLUMNS, "nutrients_not_tracked"]);
        assert.deepEqual(head.slice(10, 13), ["protein_g", "carbs_g", "fat_g"]);
        assert.ok(head.includes("vitamin_b12_ug") && head.includes("sodium_mg"));
        const [rotiRow, guessRow] = csv.slice(2, 4).map((l) => l.split(","));
        assert.equal(Number(rotiRow[10]), Math.round((per100("fdc:2707713").n![0] as number) * 800) / 1000);
        assert.equal(rotiRow.at(-1), "");
        assert.deepEqual(guessRow.slice(10, -1).filter((c) => c !== ""), [], "a guess's cells are blank, never 0");
        assert.equal(guessRow.at(-1), "rough guess");

        const footer = csv.filter((l) => l !== "").at(-1)!;
        assert.deepEqual(csvCells(footer), [CSV_FOOTER], "the footer is one cell, its comma inside the quotes");
        assert.equal(CSV_FOOTER.split("USDA FoodData Central").length, 2, "the sources are named once");
        resetUserLimits(u.id);
    });
});
