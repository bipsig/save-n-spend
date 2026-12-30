import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import type { FoodTable, MyFood } from "@snack-n-sweat/types";
import { TABLE_FILE } from "../scripts/buildFoods";
import { findFood, indexFoods, normalizeName, searchFoods, singularName } from "./findFood";

const table = JSON.parse(fs.readFileSync(TABLE_FILE, "utf8")) as FoodTable;
const index = indexFoods(table);

type Grade = "exact" | "close" | "none" | "wrong";

/**
 * The 20 made-up meals of the feasibility test, as the rule parser splits them (41 items), with
 * the food each item should get and how good that food is for the dish: exact (the same dish),
 * close (the same food, kcal probably within about 25%), none (no figure; the app opens "Pick a
 * dish") or wrong (a different food).
 */
const SAMPLE: { meal: number; item: string; want: string[] | null; grade: Grade }[] = [
    { meal: 1, item: "rotis", want: ["fdc:2707713"], grade: "exact" },
    { meal: 1, item: "dal makhani", want: ["recipe:dal-makhani"], grade: "exact" },
    { meal: 1, item: "rice", want: ["fdc:2708408"], grade: "exact" },
    { meal: 2, item: "masala dosa", want: ["fdc:2709129"], grade: "exact" },
    { meal: 2, item: "filter coffee", want: ["recipe:filter-coffee"], grade: "exact" },
    { meal: 3, item: "idli", want: ["fdc:2708346"], grade: "exact" },
    { meal: 3, item: "sambar", want: ["fdc:2707430"], grade: "exact" },
    { meal: 3, item: "coconut chutney", want: ["recipe:coconut-chutney"], grade: "exact" },
    { meal: 4, item: "chicken biryani", want: ["fdc:2706538"], grade: "exact" },
    { meal: 4, item: "raita", want: ["recipe:cucumber-raita"], grade: "exact" },
    { meal: 5, item: "poha", want: ["recipe:poha"], grade: "exact" },
    { meal: 5, item: "chai", want: ["recipe:masala-chai"], grade: "exact" },
    { meal: 6, item: "aloo paratha", want: ["recipe:aloo-paratha"], grade: "exact" },
    { meal: 6, item: "curd", want: ["fdc:2705418"], grade: "exact" },
    { meal: 7, item: "rajma chawal", want: ["recipe:rajma", "fdc:2708408"], grade: "exact" },
    { meal: 8, item: "boiled eggs", want: ["fdc:2707154"], grade: "exact" },
    { meal: 8, item: "brown bread toast", want: ["fdc:2707710"], grade: "exact" },
    { meal: 9, item: "chole bhature", want: ["recipe:chole", "recipe:bhatura"], grade: "exact" },
    { meal: 10, item: "paneer butter masala", want: ["recipe:paneer-butter-masala"], grade: "exact" },
    { meal: 10, item: "butter naan", want: ["recipe:butter-naan"], grade: "exact" },
    { meal: 11, item: "maggi", want: ["recipe:maggi"], grade: "exact" },
    { meal: 11, item: "nimbu pani", want: ["fdc:2710570"], grade: "close" },
    { meal: 12, item: "upma", want: ["fdc:2709128"], grade: "exact" },
    { meal: 12, item: "banana", want: ["fdc:2709224"], grade: "exact" },
    { meal: 13, item: "samosa", want: ["fdc:2708730"], grade: "exact" },
    { meal: 13, item: "chai", want: ["recipe:masala-chai"], grade: "exact" },
    { meal: 14, item: "khichdi", want: ["fdc:2709030"], grade: "exact" },
    { meal: 14, item: "papad", want: ["fdc:2707429"], grade: "exact" },
    { meal: 14, item: "pickle", want: ["recipe:mango-pickle"], grade: "close" },
    { meal: 15, item: "fish curry rice", want: ["fdc:2706461"], grade: "exact" },
    { meal: 16, item: "aloo tikki", want: ["fdc:2709510"], grade: "close" },
    { meal: 17, item: "oats", want: ["fdc:2708381"], grade: "exact" },
    { meal: 17, item: "milk", want: ["fdc:2705385"], grade: "exact" },
    { meal: 17, item: "apple", want: ["fdc:2709215"], grade: "exact" },
    { meal: 18, item: "palak paneer", want: ["fdc:2709631"], grade: "exact" },
    { meal: 18, item: "chapati", want: ["fdc:2707713"], grade: "exact" },
    { meal: 18, item: "salad", want: ["fdc:2709822"], grade: "close" },
    { meal: 19, item: "mutton curry", want: ["fdc:2706413"], grade: "close" },
    { meal: 19, item: "roti", want: ["fdc:2707713"], grade: "exact" },
    { meal: 20, item: "lassi", want: ["recipe:sweet-lassi"], grade: "close" },
    { meal: 20, item: "gulab jamun", want: ["recipe:gulab-jamun"], grade: "exact" },
];

const ids = (q: string) => {
    const hit = findFood(q, index);
    return hit && hit.via !== "mine" ? hit.foods.map((f) => f.id) : null;
};

describe("normalizeName and singularName", () => {
    it("lower-cases, drops punctuation and accents, and makes words singular", () => {
        assert.equal(normalizeName("  Dal-Makhani, (Home)! "), "dal makhani home");
        assert.equal(normalizeName("Crème brûlée"), "creme brulee");
        assert.equal(singularName("rotis"), "roti");
        assert.equal(singularName("boiled eggs"), "boiled egg");
        assert.equal(singularName("curries"), "curry");
        assert.equal(singularName("tomatoes"), "tomato");
        assert.equal(singularName("chole bhature"), "chole bhature");
        assert.equal(singularName("dal"), "dal");
    });
});

describe("findFood on the checked-in table", () => {
    it("gives every item of the 20 sample meals its expected food and figure", (t) => {
        for (const s of SAMPLE) assert.deepEqual(ids(s.item), s.want, `meal ${s.meal}: ${s.item}`);
        const tally = Object.fromEntries((["exact", "close", "none", "wrong"] as Grade[]).map((g) => [g, SAMPLE.filter((s) => s.grade === g).length]));
        t.diagnostic(`sample items ${SAMPLE.length}: ${JSON.stringify(tally)}; usable ${tally.exact + tally.close} of ${SAMPLE.length}`);
        assert.equal(index.byId.get("fdc:2707713")?.kcal100, 299);
        assert.equal(index.byId.get("fdc:2706538")?.kcal100, 104);
        assert.equal(index.byId.get("recipe:masala-chai")?.kcal100, 53);
    });

    it("never maps a dish to the food USDA names alike but isn't it", () => {
        // Each of these went wrong in the feasibility test, or would with a plain word search.
        const MUST_NOT: { item: string; never: RegExp }[] = [
            { item: "poha", never: /groundcherr|rice milk/i },
            { item: "rice", never: /rice milk|rice cake|rice flour/i },
            { item: "chai", never: /soy|silk|chai latte/i },
            { item: "tea", never: /iced|leaf/i },
            { item: "curd", never: /soybean|tofu/i },
            { item: "dahi", never: /soybean|tofu/i },
            { item: "butter naan", never: /^butter(,|$)/i },
            { item: "oats", never: /raw|dry|cereal/i },
            { item: "pickle", never: /dill|cucumber|pickles/i },
            { item: "achar", never: /dill|cucumber|pickles/i },
            { item: "lassi", never: /kefir/i },
            { item: "maggi", never: /soup/i },
            { item: "coconut chutney", never: /^chutney$/i },
            { item: "dal makhani", never: /lentil curry/i },
            { item: "paneer butter masala", never: /^cheese/i },
            { item: "milk", never: /human|rice|soy|almond|coconut/i },
            { item: "doodh", never: /human|rice|soy|almond|coconut/i },
            { item: "egg", never: /eggplant|nog|substitute/i },
            { item: "chapati", never: /tortilla|pita/i },
            { item: "coffee", never: /creamer|liqueur|instant/i },
        ];
        for (const { item, never } of MUST_NOT) {
            const hit = findFood(item, index);
            assert.ok(hit && hit.via !== "mine", `${item}: no food`);
            for (const f of hit.foods) assert.doesNotMatch(f.name, never, `${item} → ${f.name}`);
        }
        assert.equal(findFood("gulab jamun", index)?.via, "alias");
        // A combined dish keeps both halves.
        assert.deepEqual(ids("rajma chawal")?.length, 2);
        assert.deepEqual(ids("chole bhature"), ["recipe:chole", "recipe:bhatura"]);
        // Dishes the table lacks get nothing rather than a near miss.
        for (const item of ["pani puri", "chicken tikka", "jalebi", "rasgulla", "momos"]) assert.equal(ids(item), null, item);
    });

    it("prefers the user's own figure, and matches a plural to the alias", () => {
        const mine: MyFood = { key: "chai", label: "My chai", unit: "cup", grams: 150, kcalPerUnit: 90, nutrientsPerUnit: null, updatedAt: "2026-12-28T00:00:00.000Z" };
        assert.deepEqual(findFood("Chai", index, [mine]), { via: "mine", myFood: mine });
        assert.deepEqual(ids("Samosas"), ["fdc:2708730"]);
    });

    it("finds a food by every word of its name, and nothing for a dish the table lacks", () => {
        assert.deepEqual(ids("chicken curry with rice"), ["fdc:2706438"]);
        assert.equal(findFood("biryani", index)?.via, "alias");
        assert.equal(findFood("idli", index)?.via, "name");
        assert.equal(ids("pani puri"), null);
        assert.equal(ids(""), null);
    });
});

describe("searchFoods", () => {
    it("lists the exact alias first, then aliases it starts, then names, at most 20", () => {
        const list = searchFoods("masala", index).map((f) => f.id);
        assert.ok(list.length > 0 && list.length <= 20);
        const dosa = searchFoods("dosa", index).map((f) => f.id);
        assert.equal(dosa[0], "fdc:2708347");
        assert.ok(dosa.includes("fdc:2709129"));
        assert.equal(searchFoods("   ", index).length, 0);
    });
});
