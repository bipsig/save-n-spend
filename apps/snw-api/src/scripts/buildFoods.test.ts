import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { TABLE_FILE, buildTable, checkTable, diffTables, readHandMade, serializeTable, type BuildInput, type FoodsFile } from "./buildFoods";

// A few rows in the bulk files' own shape, enough to drive every rule of the build.
const usda = (fdcId: number, description: string, kcal: number | null, portions: { portionDescription: string; gramWeight: number }[] = []) => ({
    fdcId,
    description,
    publicationDate: "10/31/2024",
    foodNutrients: [
        ...(kcal === null ? [] : [{ nutrient: { number: "208" }, amount: kcal }]),
        { nutrient: { number: "203" }, amount: 10.04 },
        { nutrient: { number: "205" }, amount: 50 },
        { nutrient: { number: "204" }, amount: 5 },
    ],
    foodPortions: portions,
});

const input = (over: Partial<BuildInput> = {}): BuildInput => ({
    fndds: {
        file: "surveyDownload.json",
        foods: [
            usda(1, "Bread, chappatti or roti", 299, [
                { portionDescription: "Quantity not specified", gramWeight: 40 },
                { portionDescription: "1 medium chappatti or roti (7\")", gramWeight: 40 },
                { portionDescription: "1 surface inch", gramWeight: 1 },
                { portionDescription: "1 cup", gramWeight: 240 },
            ]),
            usda(2, "Tea, hot, with milk", 51, [{ portionDescription: "1 cup", gramWeight: 240 }]),
            usda(3, "Milk, human", null),
            usda(4, "Lard", 902),
        ],
    },
    sr: {
        file: "sr_legacy.json",
        foods: [usda(10, "Wheat flour, whole-grain", 340), usda(11, "Groundcherries, (cape-gooseberries or poha), raw", 53)],
    },
    aliases: { roti: ["fdc:1"], chai: ["fdc:2"] },
    portions: { units: { katori: 150 }, foods: { "fdc:1": { piece: 40 }, "fdc:2": { cup: 150 } } },
    recipes: [{ id: "recipe:roti-home", name: "home roti", ingredients: [{ food: "fdc:10", g: 60 }], cookedYieldG: 80 }],
    ...over,
});

describe("buildTable", () => {
    it("keeps FNDDS, and SR Legacy only for what the hand-made files use", () => {
        const { table, problems, leftOut } = buildTable(input());
        assert.deepEqual(problems, []);
        assert.deepEqual(table.foods.map((f) => f.id), ["fdc:1", "fdc:2", "fdc:10", "recipe:roti-home"]);
        assert.deepEqual(leftOut, ["fdc:4 Lard (902 kcal per 100 g)"]);
        assert.deepEqual(table.sources.map((s) => [s.name, s.kept, s.published]), [["FNDDS", 2, "2024-10-31"], ["SR Legacy", 1, "2024-10-31"]]);
    });

    it("reads FNDDS portions, adds Indian units, and lets a reviewed figure replace USDA's for its unit", () => {
        const { table } = buildTable(input());
        const [roti, tea] = table.foods;
        assert.deepEqual(roti.portions, [
            { unit: "serving", grams: 40 },
            { unit: "medium chappatti or roti", grams: 40 },
            { unit: "cup", grams: 240 },
            { unit: "piece", grams: 40 },
        ]);
        assert.deepEqual(tea.portions, [{ unit: "cup", grams: 150 }]);
        assert.deepEqual([roti.kcal100, roti.p100, roti.source], [299, 10, "usda"]);
    });

    it("computes a recipe's figure from its ingredients and yield, and makes its name an alias", () => {
        const { table } = buildTable(input());
        const recipe = table.foods.find((f) => f.id === "recipe:roti-home");
        // 60 g of 340 kcal flour cooks to 80 g: 204 kcal ÷ 80 g × 100.
        assert.equal(recipe?.kcal100, 255);
        assert.equal(recipe?.source, "recipe");
        assert.deepEqual(table.aliases["home roti"], ["recipe:roti-home"]);
    });

    it("refuses an alias to a missing food, a twice-defined alias, a repeat of USDA's portion and a recipe on a missing food", () => {
        const { problems } = buildTable(
            input({
                aliases: { roti: ["fdc:1"], "home roti": ["fdc:1"], poha: ["fdc:999"], "Bad Key": ["fdc:1"] },
                portions: { units: {}, foods: { "fdc:1": { cup: 240 } } },
                recipes: [
                    { id: "recipe:roti-home", name: "home roti", ingredients: [{ food: "fdc:10", g: 60 }], cookedYieldG: 80 },
                    { id: "recipe:ghost", name: "ghost", ingredients: [{ food: "fdc:12345", g: 10 }], cookedYieldG: 10 },
                ],
            }),
        );
        assert.deepEqual(problems.sort(), [
            'alias "Bad Key" should be written "bad key"',
            'alias "poha" points at fdc:999, which is not in the table',
            'portions.json: fdc:1 "cup" repeats USDA\'s 240 g',
            "recipes.json recipe:roti-home: alias \"home roti\" is defined twice",
            "recipes.json: recipe:ghost uses fdc:12345, not USDA foods in the table",
        ]);
    });
});

describe("checkTable", () => {
    it("flags kcal out of range, a duplicate name and a recipe whose figure doesn't match its ingredients", () => {
        const { table } = buildTable(input());
        const bad: FoodsFile = JSON.parse(JSON.stringify(table));
        bad.foods[0].kcal100 = 950;
        bad.foods[1].name = "Bread, chappatti or roti";
        bad.foods[3].kcal100 = 300;
        assert.deepEqual(checkTable(bad), [
            "fdc:1 has 950 kcal per 100 g, outside 0 to 900",
            'fdc:2 and fdc:1 share the name "Bread, chappatti or roti"',
            "recipe:roti-home says 300 kcal per 100 g, its ingredients give 255",
        ]);
    });

    it("passes the checked-in table and its hand-made files", () => {
        const table = JSON.parse(fs.readFileSync(TABLE_FILE, "utf8")) as FoodsFile;
        assert.deepEqual(checkTable(table, readHandMade().recipes), []);
        assert.ok(table.foods.length > 5000);
        for (const [key, ids] of Object.entries(readHandMade().aliases)) assert.deepEqual(table.aliases[key], ids, key);
    });
});

describe("diffTables and serializeTable", () => {
    it("lists what a rebuild changes, and writes one food per line", () => {
        const before = buildTable(input()).table;
        const after: FoodsFile = JSON.parse(JSON.stringify(before));
        after.foods[0].kcal100 = 300;
        after.foods.pop();
        after.aliases.chai = ["fdc:1"];
        assert.deepEqual(diffTables(before, after), [
            "foods added 0",
            "foods removed 1: recipe:roti-home",
            "kcal per 100 g changed 1: fdc:1 299→300",
            "aliases changed 1: chai",
        ]);
        const text = serializeTable(before);
        assert.deepEqual(JSON.parse(text), before);
        assert.equal(text.split("\n").filter((l) => l.startsWith('  {"id":')).length, before.foods.length);
    });
});
