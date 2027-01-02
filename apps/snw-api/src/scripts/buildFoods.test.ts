import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { NUTRIENTS } from "../data/nutrients";
import { TABLE_FILE, TABLE_VERSION, buildTable, checkTable, diffTables, kcalChanges, readHandMade, recipeGaps, serializeTable, type BuildInput, type FoodsFile } from "./buildFoods";

// A few rows in the bulk files' own shape, enough to drive every rule of the build.
const SUG = NUTRIENTS.findIndex((x) => x.key === "sug");
const H2O = NUTRIENTS.findIndex((x) => x.key === "h2o");

// Every tracked nutrient at 1 per 100 g unless `without` names it, protein at 10.04, water at 10.
const usda = (fdcId: number, description: string, kcal: number | null, portions: { portionDescription: string; gramWeight: number }[] = [], without: string[] = []) => ({
    fdcId,
    description,
    publicationDate: "10/31/2024",
    foodNutrients: [
        ...(kcal === null ? [] : [{ nutrient: { number: "208" }, amount: kcal }]),
        ...NUTRIENTS.filter((x) => !without.includes(x.key)).map((x) => ({ nutrient: { number: x.fdc }, amount: x.key === "prot" ? 10.04 : x.key === "h2o" ? 10 : 1 })),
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
    fills: {},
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
        assert.deepEqual([roti.kcal100, roti.n[0], roti.source], [299, 10, "usda"]);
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

describe("nutrients in the v2 table", () => {
    it("writes version 2, a header naming every place in n, and one value per nutrient for every food", () => {
        const { table, problems } = buildTable(input());
        assert.deepEqual(problems, []);
        assert.equal(table.version, 2);
        assert.deepEqual(table.nutrients?.map((x) => x.key), NUTRIENTS.map((x) => x.key));
        for (const f of table.foods) assert.equal(f.n.length, NUTRIENTS.length, f.id);
        assert.equal(table.foods[0].n[0], 10, "3 significant figures");
        assert.ok(!("p100" in table.foods[0]));
    });

    it("works a recipe's nutrients out like its kcal, and its water from the cooked yield", () => {
        const recipe = buildTable(input()).table.foods.find((f) => f.id === "recipe:roti-home")!;
        // 60 g at 1 per 100 g cooks to 80 g: 0.6 ÷ 80 × 100.
        assert.equal(recipe.n[SUG], 0.75);
        // 6 g of water in 60 g of flour, 20 g taken up in cooking: 26 ÷ 80 × 100.
        assert.equal(recipe.n[H2O], 32.5);
    });

    it("leaves a recipe's nutrient null when an ingredient lacks it, and a value fill or a from fill closes it", () => {
        const lacking = input({ sr: { file: "sr.json", foods: [usda(10, "Wheat flour, whole-grain", 340, [], ["sug"]), usda(20, "Other flour", 350)] } });
        const gap = buildTable(lacking).table;
        assert.equal(gap.foods.find((f) => f.id === "fdc:10")!.n[SUG], null);
        assert.equal(gap.foods.find((f) => f.id === "recipe:roti-home")!.n[SUG], null);
        assert.deepEqual(recipeGaps(gap), ["recipe:roti-home lacks sug"]);

        const byValue = buildTable({ ...lacking, fills: { "fdc:10": { sug: { v: 0, why: "test" } } } });
        assert.deepEqual(byValue.problems, []);
        assert.equal(byValue.table.foods.find((f) => f.id === "recipe:roti-home")!.n[SUG], 0);

        // fdc:20 isn't used by any hand-made file, so it's not in the table, and a fill may still read it.
        const byFood = buildTable({ ...lacking, fills: { "fdc:10": { sug: { from: "fdc:20", why: "test" } } } });
        assert.deepEqual(byFood.problems, []);
        assert.ok(!byFood.table.foods.some((f) => f.id === "fdc:20"));
        assert.equal(byFood.table.foods.find((f) => f.id === "fdc:10")!.n[SUG], 1);
        assert.deepEqual(recipeGaps(byFood.table), []);
    });

    it("fails the build for a fill naming a missing food, a nutrient USDA has, no reason, or both v and from", () => {
        const lacking = input({ sr: { file: "sr.json", foods: [usda(10, "Wheat flour, whole-grain", 340, [], ["sug", "caf"]), usda(21, "No sugars either", 300, [], ["sug"])] } });
        const { problems } = buildTable({
            ...lacking,
            fills: {
                "fdc:999": { sug: { v: 0, why: "x" } },
                "fdc:10": { sug: { from: "fdc:12345", why: "x" }, caf: { v: 0, from: "fdc:21", why: "x" }, fat: { v: 1, why: "x" }, zzz: { v: 0, why: "x" } },
                "fdc:1": { sug: { v: 0, why: " " } },
            },
        });
        assert.deepEqual(problems.sort(), [
            'nutrientFills.json: fdc:1 sug needs a "why"',
            "nutrientFills.json: fdc:10 caf needs either \"v\" or \"from\"",
            "nutrientFills.json: fdc:10 fat is already 1 in USDA's figures, so the fill should go",
            "nutrientFills.json: fdc:10 sug takes from fdc:12345, which is not a USDA food",
            "nutrientFills.json: fdc:10 zzz is not a tracked nutrient",
            "nutrientFills.json: fdc:999 is not a USDA food in the table",
        ]);
        const fromLacking = buildTable({ ...lacking, fills: { "fdc:10": { sug: { from: "fdc:21", why: "x" } } } });
        assert.deepEqual(fromLacking.problems, ["nutrientFills.json: fdc:10 sug takes from fdc:21, which lacks it too"]);
    });

    it("refuses a value past its nutrient's ceiling, a wrong n length and a recipe whose nutrients don't match", () => {
        const { table } = buildTable(input());
        const bad: FoodsFile = JSON.parse(JSON.stringify(table));
        bad.foods[0].n[NUTRIENTS.findIndex((x) => x.key === "na")] = 40_001;
        bad.foods[1].n = bad.foods[1].n.slice(1);
        bad.foods[3].n[SUG] = 9;
        assert.deepEqual(checkTable(bad), [
            "fdc:1 has na 40001 mg per 100 g, outside 0 to 40000",
            `fdc:2 has ${NUTRIENTS.length - 1} nutrients, expected ${NUTRIENTS.length}`,
            "recipe:roti-home nutrients don't match its ingredients",
        ]);
    });

    it("fails on a kcal per 100 g that differs from the table before", () => {
        const { table } = buildTable(input());
        assert.deepEqual(kcalChanges({ foods: table.foods.map((f) => ({ id: f.id, kcal100: f.kcal100 })) }, table), []);
        const before = { foods: [{ id: "fdc:1", kcal100: 298 }, { id: "fdc:gone", kcal100: 1 }] };
        assert.deepEqual(kcalChanges(before, table), ["fdc:1 kcal per 100 g changed 298→299; phones on the older table would disagree (--allow-kcal-change)"]);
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
        assert.equal(table.version, TABLE_VERSION);
        assert.deepEqual(checkTable(table, readHandMade().recipes), []);
        // The reviewed fills close every recipe gap but the pickle's fat types (fenugreek has no figure).
        assert.deepEqual(recipeGaps(table), ["recipe:mango-pickle lacks mufa, pufa"]);
        assert.ok(table.foods.length > 5000);
        for (const [key, ids] of Object.entries(readHandMade().aliases)) assert.deepEqual(table.aliases[key], ids, key);
        assert.deepEqual(table.aliases.salt, ["fdc:173468"]);
    });

    it("finds muesli and its common misspellings, and the breakfast cereals typed in India (SNW-227)", () => {
        const table = JSON.parse(fs.readFileSync(TABLE_FILE, "utf8")) as FoodsFile;
        const food = (id: string) => table.foods.find((f) => f.id === id)!;
        // USDA SR Legacy "Cereals ready-to-eat, ALPEN", a Swiss-style muesli: 352 kcal per 100 g, 55 g a bowl (its NLEA serving).
        for (const key of ["muesli", "museli", "musli"]) assert.deepEqual(table.aliases[key], ["fdc:169075"], key);
        assert.deepEqual([food("fdc:169075").kcal100, food("fdc:169075").portions], [352, [{ unit: "bowl", grams: 55 }]]);
        assert.deepEqual(["cornflakes", "corn flakes", "chocos", "granola", "rolled oats", "oats", "poha"].map((k) => table.aliases[k].map((id) => food(id).name)), [
            ["Cereal, corn flakes, plain"], ["Cereal, corn flakes, plain"], ["Cereal, other, chocolate"], ["Cereal, granola"], ["Oats, raw"],
            ["Oatmeal, regular or quick, made with water, no added fat"], ["poha"],
        ]);
    });

    it("salts the savoury recipes, so their sodium is near USDA's own cooked dishes, and leaves the sweet ones unsalted", () => {
        const table = JSON.parse(fs.readFileSync(TABLE_FILE, "utf8")) as FoodsFile;
        const na = NUTRIENTS.findIndex((x) => x.key === "na");
        const sodium = (id: string) => table.foods.find((f) => f.id === id)!.n[na] as number;
        const salted = (id: string) => readHandMade().recipes.find((r) => r.id === id)!.ingredients.some((i) => i.food === "fdc:173468");
        // Chickpeas and kidney beans from dried, fat added: 222 and 218 mg (FNDDS).
        for (const id of ["recipe:chole", "recipe:rajma", "recipe:dal-makhani", "recipe:poha", "recipe:bhindi-masala"]) {
            assert.ok(salted(id), id);
            assert.ok(sodium(id) >= 150 && sodium(id) <= 600, `${id} ${sodium(id)} mg`);
        }
        assert.ok(sodium("recipe:mango-pickle") >= 900, "an achar is at least as salty as a brined pickle (957 mg)");
        for (const id of ["recipe:kheer", "recipe:gulab-jamun", "recipe:suji-halwa", "recipe:sweet-lassi", "recipe:masala-chai", "recipe:filter-coffee"]) {
            assert.ok(!salted(id), id);
        }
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
