// Builds src/data/foods.v2.json (design 5.1-5.3, SNW-67 design 3) from the USDA FoodData Central
// bulk JSON files, which are downloaded by hand and never checked in, and the hand-made
// aliases.json, portions.json, recipes.json and nutrientFills.json beside it.
//
//   npm run foods -- --fndds <surveyDownload.json> --sr <FoodData_Central_sr_legacy_food_json_2018-04.json>
//   npm run foods -- --check     checks the checked-in table only and writes nothing
//
// A build that fails a check writes nothing. A food's kcal per 100 g may not change from the
// table before (`--allow-kcal-change` accepts it): the server tells a hand-edited item by its
// kcal against the table's, and phones still on the older table must agree with the server.

import fs from "fs";
import path from "path";
import type { Food, FoodPortion, FoodTable } from "@snack-n-sweat/types";
import { normalizeName } from "../data/findFood";
import { FOOD_TABLE_VERSION } from "../data/foodTable";
import { NUTRIENTS, nutrientHeader } from "../data/nutrients";

export const TABLE_VERSION = FOOD_TABLE_VERSION;
const DATA = path.join(__dirname, "..", "data");
export const TABLE_FILE = path.join(DATA, `foods.v${TABLE_VERSION}.json`);
const PREVIOUS_FILE = path.join(DATA, `foods.v${TABLE_VERSION - 1}.json`);

interface FdcFood {
    fdcId: number;
    description: string;
    publicationDate?: string;
    foodNutrients?: { nutrient?: { number?: string }; amount?: number }[];
    foodPortions?: {
        portionDescription?: string;
        amount?: number;
        modifier?: string;
        measureUnit?: { name?: string };
        gramWeight?: number;
    }[];
}

export interface Recipe {
    id: string;
    name: string;
    aliases?: string[];
    ingredients: { food: string; g: number }[];
    cookedYieldG: number;
    portions?: FoodPortion[];
    note?: string | null;
}

export interface PortionsFile {
    /** Unit → usual grams when a food has no portion of its own. */
    units: Record<string, number>;
    /** Food id → Indian units FNDDS lacks (roti "piece", rice "plate"). */
    foods: Record<string, Record<string, number>>;
}

export type AliasesFile = Record<string, string[]>;

/** Food id → nutrient key → a reviewed value, or another USDA food whose figure stands in. */
export type FillsFile = Record<string, Record<string, { v?: number; from?: string; why: string }>>;

export interface Source {
    name: "FNDDS" | "SR Legacy";
    file: string;
    /** The latest publicationDate in the file. */
    published: string;
    kept: number;
}

/** A row as the build writes it: `n` always there, in NUTRIENTS order. */
export type TableFood = Omit<Food, "n" | "p100" | "c100" | "f100"> & { n: (number | null)[] };

/** The checked-in file: the served FoodTable plus where its rows came from. */
export interface FoodsFile extends Omit<FoodTable, "foods"> {
    attribution: string;
    sources: Source[];
    foods: TableFood[];
}

export interface BuildInput {
    fndds: { file: string; foods: FdcFood[] };
    sr: { file: string; foods: FdcFood[] };
    aliases: AliasesFile;
    portions: PortionsFile;
    recipes: Recipe[];
    fills: FillsFile;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
/** 3 significant figures, as the size check used. */
const sig3 = (v: number): number => (v === 0 ? 0 : Number(v.toPrecision(3)));

const nutrient = (f: FdcFood, number: string): number | null => {
    const n = f.foodNutrients?.find((x) => x.nutrient?.number === number);
    return typeof n?.amount === "number" ? n.amount : null;
};

const isoDate = (us: string | undefined): string => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(us ?? "");
    return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
};

// FNDDS describes portions as "1 cup", "1 medium chappatti or roti (7")", "Quantity not specified".
// Imperial and odd measures help nobody logging an Indian meal, so they are left out.
const SKIP_PORTION = /inch|fl oz|\boz\b|guideline|calorie|yields|package|bag|container|pouch/;

const unitOf = (p: NonNullable<FdcFood["foodPortions"]>[number]): string | null => {
    let d = (p.portionDescription ?? "").toLowerCase();
    if (!d) {
        // SR Legacy: amount + unit + modifier ("1 cup, chopped").
        if (p.amount !== 1) return null;
        const unit = p.measureUnit?.name && p.measureUnit.name !== "undetermined" ? p.measureUnit.name : "";
        d = `1 ${unit} ${p.modifier ?? ""}`.toLowerCase();
    }
    if (d === "quantity not specified") return "serving";
    if (!d.startsWith("1 ") || SKIP_PORTION.test(d)) return null;
    const unit = normalizeName(d.slice(2).replace(/\(.*?\)/g, ""));
    return unit || null;
};

const portionsOf = (f: FdcFood): FoodPortion[] => {
    const out = new Map<string, number>();
    for (const p of f.foodPortions ?? []) {
        const unit = unitOf(p);
        const grams = round1(p.gramWeight ?? 0);
        if (unit && !out.has(unit) && grams > 0) out.set(unit, grams);
    }
    return [...out].map(([unit, grams]) => ({ unit, grams }));
};

const usdaFood = (f: FdcFood): TableFood | null => {
    const kcal = nutrient(f, "208");
    if (kcal === null) return null;
    return {
        id: `fdc:${f.fdcId}`,
        name: f.description.trim(),
        kcal100: Math.round(kcal),
        n: NUTRIENTS.map((x) => {
            const v = nutrient(f, x.fdc);
            return v === null ? null : sig3(v);
        }),
        portions: portionsOf(f),
        source: "usda",
    };
};

/** kcal per 100 g = Σ(ingredient grams × its kcal per gram) ÷ cooked yield × 100. Each nutrient
 *  the same way, null when any ingredient lacks it. */
export const recipeFigures = (recipe: Recipe, byId: Map<string, TableFood>) => {
    const sum = (pick: (f: TableFood) => number | null) => {
        let total = 0;
        for (const { food, g } of recipe.ingredients) {
            const v = pick(byId.get(food) as TableFood);
            if (v === null) return null;
            total += (g * v) / 100;
        }
        return (total / recipe.cookedYieldG) * 100;
    };
    const kcal = sum((f) => f.kcal100) ?? 0;
    // Cooking's change in weight is water gained or boiled off (USDA's yield method), so water
    // alone is not a plain sum. A yield that boils off more water than there was reads below 0,
    // which the range check refuses.
    const rawG = recipe.ingredients.reduce((s, i) => s + i.g, 0);
    const water = (v: number) => v + ((recipe.cookedYieldG - rawG) / recipe.cookedYieldG) * 100;
    return {
        kcal100: Math.round(kcal),
        n: NUTRIENTS.map((x, i) => {
            const v = sum((f) => f.n[i]);
            return v === null ? null : sig3(x.key === "h2o" ? water(v) : v);
        }),
    };
};

/** Fills USDA foods' gaps from nutrientFills.json, in place. Each fill names a USDA food in the
 *  table, a tracked nutrient that food lacks, a reason, and either a value or a USDA food
 *  (in the table or not) that has the figure. */
export const applyFills = (fills: FillsFile, table: Map<string, TableFood>, anyUsda: Map<string, TableFood>): string[] => {
    const problems: string[] = [];
    const index = new Map(NUTRIENTS.map((x, i) => [x.key as string, i]));
    for (const [id, byKey] of Object.entries(fills)) {
        const food = table.get(id);
        if (!food || food.source !== "usda") {
            problems.push(`nutrientFills.json: ${id} is not a USDA food in the table`);
            continue;
        }
        for (const [key, fill] of Object.entries(byKey)) {
            const i = index.get(key);
            const where = `nutrientFills.json: ${id} ${key}`;
            if (i === undefined) problems.push(`${where} is not a tracked nutrient`);
            else if (!fill.why?.trim()) problems.push(`${where} needs a "why"`);
            else if ((fill.v === undefined) === (fill.from === undefined)) problems.push(`${where} needs either "v" or "from"`);
            else if (food.n[i] !== null) problems.push(`${where} is already ${food.n[i]} in USDA's figures, so the fill should go`);
            else if (fill.from !== undefined) {
                const v = anyUsda.get(fill.from)?.n[i];
                if (v === undefined) problems.push(`${where} takes from ${fill.from}, which is not a USDA food`);
                else if (v === null) problems.push(`${where} takes from ${fill.from}, which lacks it too`);
                else food.n[i] = v;
            }
            else if (typeof fill.v === "number" && fill.v >= 0) food.n[i] = sig3(fill.v);
            else problems.push(`${where} has the value ${fill.v}`);
        }
    }
    return problems;
};

const latest = (foods: FdcFood[]) =>
    foods.map((f) => isoDate(f.publicationDate)).reduce((a, b) => (b > a ? b : a), "");

/** Everything the hand-made files reference must exist; problems come back as plain lines. */
export const buildTable = (input: BuildInput): { table: FoodsFile; problems: string[]; leftOut: string[] } => {
    const problems: string[] = [];
    const leftOut: string[] = [];
    // USDA rows with no energy figure, or one past 900 kcal per 100 g (lard reads 902), are left out.
    const usable = (f: TableFood | null): f is TableFood => {
        if (f && f.kcal100 <= 900) return true;
        if (f) leftOut.push(`${f.id} ${f.name} (${f.kcal100} kcal per 100 g)`);
        return false;
    };
    const fndds = input.fndds.foods.map(usdaFood).filter(usable);
    const srAll = new Map(input.sr.foods.map(usdaFood).filter(usable).map((f) => [f.id, f] as const));
    const fnddsIds = new Set(fndds.map((f) => f.id));

    const referenced = new Set<string>([
        ...Object.values(input.aliases).flat(),
        ...Object.keys(input.portions.foods),
        ...input.recipes.flatMap((r) => r.ingredients.map((i) => i.food)),
    ]);
    const sr = [...referenced]
        .filter((id) => !fnddsIds.has(id) && srAll.has(id))
        .map((id) => srAll.get(id) as TableFood)
        .sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4)));
    const usda = [...fndds.sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4))), ...sr];
    const byId = new Map(usda.map((f) => [f.id, f]));
    // A `from` reads the other food as USDA gives it, so fills never chain.
    const asGiven = new Map<string, TableFood>();
    for (const f of [...srAll.values(), ...fndds]) asGiven.set(f.id, { ...f, n: [...f.n] });
    problems.push(...applyFills(input.fills, byId, asGiven));

    for (const [id, units] of Object.entries(input.portions.foods)) {
        const food = byId.get(id);
        if (!food) {
            problems.push(`portions.json: ${id} is not in the table`);
            continue;
        }
        for (const [unit, grams] of Object.entries(units)) {
            // An Indian cup of chai is 150 ml, USDA's is 240: the reviewed figure wins for its unit.
            const usdaPortion = food.portions.find((p) => p.unit === unit);
            if (usdaPortion?.grams === grams) problems.push(`portions.json: ${id} "${unit}" repeats USDA's ${grams} g`);
            else if (usdaPortion) usdaPortion.grams = grams;
            else food.portions.push({ unit, grams });
        }
    }

    const recipes: TableFood[] = [];
    for (const r of input.recipes) {
        const missing = r.ingredients.filter((i) => !i.food.startsWith("fdc:") || !byId.has(i.food));
        if (missing.length) {
            problems.push(`recipes.json: ${r.id} uses ${missing.map((i) => i.food).join(", ")}, not USDA foods in the table`);
            continue;
        }
        recipes.push({
            id: r.id,
            name: r.name,
            ...recipeFigures(r, byId),
            portions: r.portions ?? [],
            source: "recipe",
            recipe: { ingredients: r.ingredients, cookedYieldG: r.cookedYieldG, note: r.note ?? null },
        });
    }
    recipes.sort((a, b) => a.id.localeCompare(b.id));

    const aliases: AliasesFile = {};
    const addAlias = (key: string, ids: string[], from: string) => {
        if (key in aliases) problems.push(`${from}: alias "${key}" is defined twice`);
        aliases[key] = ids;
    };
    for (const [key, ids] of Object.entries(input.aliases)) addAlias(key, ids, "aliases.json");
    const built = new Set(recipes.map((r) => r.id));
    for (const r of input.recipes.filter((x) => built.has(x.id))) {
        for (const key of [r.name, ...(r.aliases ?? [])]) addAlias(normalizeName(key), [r.id], `recipes.json ${r.id}`);
    }

    const table: FoodsFile = {
        version: TABLE_VERSION,
        attribution: "USDA FoodData Central (public domain, CC0 1.0); recipe figures computed from it",
        sources: [
            { name: "FNDDS", file: path.basename(input.fndds.file), published: latest(input.fndds.foods), kept: fndds.length },
            { name: "SR Legacy", file: path.basename(input.sr.file), published: latest(input.sr.foods), kept: sr.length },
        ],
        nutrients: nutrientHeader(),
        portions: Object.fromEntries(Object.entries(input.portions.units).sort(([a], [b]) => a.localeCompare(b))),
        aliases: Object.fromEntries(Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b))),
        foods: [...usda, ...recipes],
    };
    return { table, problems: [...problems, ...checkTable(table, input.recipes)], leftOut };
};

/** The table checks of design 5.1 and SNW-67 3.1. Run at build, by `--check` and by the tests on the checked-in file. */
export const checkTable = (table: FoodsFile, recipes?: Recipe[]): string[] => {
    const problems: string[] = [];
    if (table.version !== TABLE_VERSION) problems.push(`version is ${table.version}, expected ${TABLE_VERSION}`);
    if (JSON.stringify(table.nutrients) !== JSON.stringify(nutrientHeader())) problems.push("the nutrients header doesn't match NUTRIENTS");

    const byId = new Map<string, TableFood>();
    const names = new Map<string, string>();
    for (const f of table.foods) {
        if (byId.has(f.id)) problems.push(`${f.id} appears twice`);
        byId.set(f.id, f);
        const name = normalizeName(f.name);
        const other = names.get(name);
        if (other) problems.push(`${f.id} and ${other} share the name "${f.name}"`);
        names.set(name, f.id);
        if (!(f.kcal100 >= 0 && f.kcal100 <= 900)) problems.push(`${f.id} has ${f.kcal100} kcal per 100 g, outside 0 to 900`);
        if (!Array.isArray(f.n) || f.n.length !== NUTRIENTS.length) problems.push(`${f.id} has ${f.n?.length} nutrients, expected ${NUTRIENTS.length}`);
        else {
            f.n.forEach((v, i) => {
                const x = NUTRIENTS[i];
                if (v !== null && !(v >= 0 && v <= x.max100)) problems.push(`${f.id} has ${x.key} ${v} ${x.unit} per 100 g, outside 0 to ${x.max100}`);
            });
        }
        const units = new Set<string>();
        for (const p of f.portions) {
            if (units.has(p.unit)) problems.push(`${f.id} has the portion "${p.unit}" twice`);
            units.add(p.unit);
            if (!(p.grams > 0)) problems.push(`${f.id} portion "${p.unit}" has ${p.grams} g`);
        }
    }

    for (const f of table.foods) {
        if (f.source !== "recipe") continue;
        const r = f.recipe;
        if (!r || !(r.cookedYieldG > 0) || r.ingredients.length === 0) {
            problems.push(`${f.id} needs ingredients and a cooked yield`);
            continue;
        }
        const bad = r.ingredients.filter((i) => byId.get(i.food)?.source !== "usda" || !(i.g > 0));
        if (bad.length) {
            problems.push(`${f.id} ingredients ${bad.map((i) => i.food).join(", ")} are not USDA foods with grams`);
            continue;
        }
        const want = recipeFigures({ ...r, id: f.id, name: f.name } as Recipe, byId);
        if (want.kcal100 !== f.kcal100) problems.push(`${f.id} says ${f.kcal100} kcal per 100 g, its ingredients give ${want.kcal100}`);
        else if (JSON.stringify(want.n) !== JSON.stringify(f.n)) problems.push(`${f.id} nutrients don't match its ingredients`);
    }
    if (recipes) {
        const ids = new Set<string>();
        for (const r of recipes) {
            if (!/^recipe:[a-z0-9-]+$/.test(r.id)) problems.push(`recipes.json: id "${r.id}" should be recipe:<lower-case-slug>`);
            if (ids.has(r.id)) problems.push(`recipes.json: ${r.id} appears twice`);
            ids.add(r.id);
        }
    }

    for (const [key, ids] of Object.entries(table.aliases)) {
        if (!key || key !== normalizeName(key)) problems.push(`alias "${key}" should be written "${normalizeName(key)}"`);
        if (ids.length === 0) problems.push(`alias "${key}" points at nothing`);
        if (new Set(ids).size !== ids.length) problems.push(`alias "${key}" repeats a food`);
        for (const id of ids) if (!byId.has(id)) problems.push(`alias "${key}" points at ${id}, which is not in the table`);
    }
    for (const [unit, grams] of Object.entries(table.portions)) {
        if (unit !== normalizeName(unit)) problems.push(`portion unit "${unit}" should be written "${normalizeName(unit)}"`);
        if (!(grams > 0)) problems.push(`portion unit "${unit}" has ${grams} g`);
    }
    return problems;
};

/** Foods whose kcal per 100 g differs from the table before: a problem unless the reviewer allows it. */
export const kcalChanges = (before: { foods: { id: string; kcal100: number }[] } | null, after: FoodsFile): string[] => {
    if (!before) return [];
    const old = new Map(before.foods.map((f) => [f.id, f.kcal100]));
    return after.foods
        .filter((f) => old.has(f.id) && old.get(f.id) !== f.kcal100)
        .map((f) => `${f.id} kcal per 100 g changed ${old.get(f.id)}→${f.kcal100}; phones on the older table would disagree (--allow-kcal-change)`);
};

/** Per recipe, the nutrients it still lacks after fills: those stay "not tracked" for it. */
export const recipeGaps = (table: FoodsFile): string[] =>
    table.foods
        .filter((f) => f.source === "recipe" && f.n.some((v) => v === null))
        .map((f) => `${f.id} lacks ${f.n.flatMap((v, i) => (v === null ? [NUTRIENTS[i].key] : [])).join(", ")}`);

/** What a rebuild changes, for the reviewer: foods added, removed, re-figured; aliases changed. */
export const diffTables = (before: { foods: { id: string; kcal100: number }[]; aliases: Record<string, string[]> } | null, after: FoodsFile): string[] => {
    if (!before) return [`new table: ${after.foods.length} foods, ${Object.keys(after.aliases).length} aliases`];
    const old = new Map(before.foods.map((f) => [f.id, f]));
    const now = new Map(after.foods.map((f) => [f.id, f]));
    const added = [...now.keys()].filter((id) => !old.has(id));
    const removed = [...old.keys()].filter((id) => !now.has(id));
    const changed = [...now.values()].filter((f) => old.has(f.id) && old.get(f.id)?.kcal100 !== f.kcal100);
    const aliasChanged = [...new Set([...Object.keys(before.aliases), ...Object.keys(after.aliases)])].filter(
        (k) => JSON.stringify(before.aliases[k]) !== JSON.stringify(after.aliases[k]),
    );
    const list = (ids: string[]) => (ids.length ? `: ${ids.slice(0, 20).join(", ")}${ids.length > 20 ? ", ..." : ""}` : "");
    return [
        `foods added ${added.length}${list(added)}`,
        `foods removed ${removed.length}${list(removed)}`,
        `kcal per 100 g changed ${changed.length}${list(changed.map((f) => `${f.id} ${old.get(f.id)?.kcal100}→${f.kcal100}`))}`,
        `aliases changed ${aliasChanged.length}${list(aliasChanged)}`,
    ];
};

/** One food per line, so a rebuild's git diff reads row by row. */
export const serializeTable = (t: FoodsFile): string => {
    const j = JSON.stringify;
    const lines = (entries: string[]) => `[\n${entries.map((e) => `  ${e}`).join(",\n")}\n ]`;
    const aliases = Object.entries(t.aliases).map(([k, ids]) => `  ${j(k)}: ${j(ids)}`);
    return [
        `{\n "version": ${t.version},`,
        ` "attribution": ${j(t.attribution)},`,
        ` "sources": ${lines(t.sources.map((s) => j(s)))},`,
        ` "nutrients": ${lines((t.nutrients ?? []).map((x) => j(x)))},`,
        ` "portions": ${j(t.portions)},`,
        ` "aliases": {\n${aliases.join(",\n")}\n },`,
        ` "foods": ${lines(t.foods.map((f) => j(f)))}\n}\n`,
    ].join("\n");
};

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, "utf8")) as T;

export const readHandMade = () => ({
    aliases: readJson<AliasesFile>(path.join(DATA, "aliases.json")),
    portions: readJson<PortionsFile>(path.join(DATA, "portions.json")),
    recipes: readJson<Recipe[]>(path.join(DATA, "recipes.json")),
    fills: readJson<FillsFile>(path.join(DATA, "nutrientFills.json")),
});

const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
};

const main = () => {
    if (process.argv.includes("--check")) {
        if (!fs.existsSync(TABLE_FILE)) throw new Error(`${TABLE_FILE} is missing`);
        const table = readJson<FoodsFile>(TABLE_FILE);
        const problems = checkTable(table, readHandMade().recipes);
        problems.forEach((p) => console.error(`✗ ${p}`));
        console.log(`${table.foods.length} foods, ${Object.keys(table.aliases).length} aliases, ${problems.length} problems`);
        process.exitCode = problems.length ? 1 : 0;
        return;
    }
    const fnddsFile = arg("--fndds");
    const srFile = arg("--sr");
    if (!fnddsFile || !srFile) {
        console.error("Usage: npm run foods -- --fndds <surveyDownload.json> --sr <sr_legacy_food.json>  (or --check)");
        process.exitCode = 2;
        return;
    }
    // The table this one replaces: this version's file, or the version before on a first build.
    const beforeFile = [TABLE_FILE, PREVIOUS_FILE].find((f) => fs.existsSync(f));
    const before = beforeFile ? readJson<FoodsFile>(beforeFile) : null;
    const { table, problems: found, leftOut } = buildTable({
        fndds: { file: fnddsFile, foods: readJson<{ SurveyFoods: FdcFood[] }>(fnddsFile).SurveyFoods },
        sr: { file: srFile, foods: readJson<{ SRLegacyFoods: FdcFood[] }>(srFile).SRLegacyFoods },
        ...readHandMade(),
    });
    const problems = [...found, ...(process.argv.includes("--allow-kcal-change") ? [] : kcalChanges(before, table))];
    if (problems.length) {
        problems.forEach((p) => console.error(`✗ ${p}`));
        console.error(`${problems.length} problems; ${path.basename(TABLE_FILE)} not written`);
        process.exitCode = 1;
        return;
    }
    leftOut.forEach((line) => console.log(`left out: ${line}`));
    if (beforeFile) console.log(`compared with ${path.basename(beforeFile)}`);
    diffTables(before, table).forEach((line) => console.log(line));
    recipeGaps(table).forEach((line) => console.log(`not tracked: ${line}`));
    const recipes = table.foods.filter((f) => f.source === "recipe").length;
    const out = serializeTable(table);
    fs.writeFileSync(TABLE_FILE, out);
    console.log(
        `wrote ${path.basename(TABLE_FILE)}: ${table.foods.length - recipes} USDA foods (${table.sources
            .map((s) => `${s.name} ${s.kept}`)
            .join(", ")}), ${recipes} recipes, ${Object.keys(table.aliases).length} aliases, ${(out.length / 1024).toFixed(0)} KB`,
    );
};

if (require.main === module) main();
