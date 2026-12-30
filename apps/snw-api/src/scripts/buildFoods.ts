// Builds src/data/foods.v1.json (design 5.1-5.3) from the USDA FoodData Central bulk JSON files,
// which are downloaded by hand and never checked in, and the hand-made aliases.json,
// portions.json and recipes.json beside it.
//
//   npm run foods -- --fndds <surveyDownload.json> --sr <FoodData_Central_sr_legacy_food_json_2018-04.json>
//   npm run foods -- --check     checks the checked-in table only and writes nothing
//
// A build that fails a check writes nothing.

import fs from "fs";
import path from "path";
import type { Food, FoodPortion, FoodTable } from "@snack-n-sweat/types";
import { normalizeName } from "../data/findFood";

export const TABLE_VERSION = 1;
const DATA = path.join(__dirname, "..", "data");
export const TABLE_FILE = path.join(DATA, `foods.v${TABLE_VERSION}.json`);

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

export interface Source {
    name: "FNDDS" | "SR Legacy";
    file: string;
    /** The latest publicationDate in the file. */
    published: string;
    kept: number;
}

/** The checked-in file: the served FoodTable plus where its rows came from. */
export interface FoodsFile extends FoodTable {
    attribution: string;
    sources: Source[];
}

export interface BuildInput {
    fndds: { file: string; foods: FdcFood[] };
    sr: { file: string; foods: FdcFood[] };
    aliases: AliasesFile;
    portions: PortionsFile;
    recipes: Recipe[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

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

const usdaFood = (f: FdcFood): Food | null => {
    const kcal = nutrient(f, "208");
    if (kcal === null) return null;
    const opt = (n: string) => {
        const v = nutrient(f, n);
        return v === null ? null : round1(v);
    };
    return {
        id: `fdc:${f.fdcId}`,
        name: f.description.trim(),
        kcal100: Math.round(kcal),
        p100: opt("203"),
        c100: opt("205"),
        f100: opt("204"),
        portions: portionsOf(f),
        source: "usda",
    };
};

/** kcal per 100 g = Σ(ingredient grams × its kcal per gram) ÷ cooked yield × 100. Same for p, c, f. */
export const recipeFigures = (recipe: Recipe, byId: Map<string, Food>) => {
    const sum = (pick: (f: Food) => number | null) => {
        let total = 0;
        for (const { food, g } of recipe.ingredients) {
            const v = pick(byId.get(food) as Food);
            if (v === null) return null;
            total += (g * v) / 100;
        }
        return (total / recipe.cookedYieldG) * 100;
    };
    const kcal = sum((f) => f.kcal100) ?? 0;
    const opt = (pick: (f: Food) => number | null) => {
        const v = sum(pick);
        return v === null ? null : round1(v);
    };
    return { kcal100: Math.round(kcal), p100: opt((f) => f.p100 ?? null), c100: opt((f) => f.c100 ?? null), f100: opt((f) => f.f100 ?? null) };
};

const latest = (foods: FdcFood[]) =>
    foods.map((f) => isoDate(f.publicationDate)).reduce((a, b) => (b > a ? b : a), "");

/** Everything the hand-made files reference must exist; problems come back as plain lines. */
export const buildTable = (input: BuildInput): { table: FoodsFile; problems: string[]; leftOut: string[] } => {
    const problems: string[] = [];
    const leftOut: string[] = [];
    // USDA rows with no energy figure, or one past 900 kcal per 100 g (lard reads 902), are left out.
    const usable = (f: Food | null): f is Food => {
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
        .map((id) => srAll.get(id) as Food)
        .sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4)));
    const usda = [...fndds.sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4))), ...sr];
    const byId = new Map(usda.map((f) => [f.id, f]));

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

    const recipes: Food[] = [];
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
        portions: Object.fromEntries(Object.entries(input.portions.units).sort(([a], [b]) => a.localeCompare(b))),
        aliases: Object.fromEntries(Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b))),
        foods: [...usda, ...recipes],
    };
    return { table, problems: [...problems, ...checkTable(table, input.recipes)], leftOut };
};

/** The table checks of design 5.1. Run at build, by `--check` and by the tests on the checked-in file. */
export const checkTable = (table: FoodsFile, recipes?: Recipe[]): string[] => {
    const problems: string[] = [];
    if (table.version !== TABLE_VERSION) problems.push(`version is ${table.version}, expected ${TABLE_VERSION}`);

    const byId = new Map<string, Food>();
    const names = new Map<string, string>();
    for (const f of table.foods) {
        if (byId.has(f.id)) problems.push(`${f.id} appears twice`);
        byId.set(f.id, f);
        const name = normalizeName(f.name);
        const other = names.get(name);
        if (other) problems.push(`${f.id} and ${other} share the name "${f.name}"`);
        names.set(name, f.id);
        if (!(f.kcal100 >= 0 && f.kcal100 <= 900)) problems.push(`${f.id} has ${f.kcal100} kcal per 100 g, outside 0 to 900`);
        for (const k of ["p100", "c100", "f100"] as const) {
            const v = f[k];
            if (v != null && !(v >= 0 && v <= 100)) problems.push(`${f.id} has ${k} ${v}, outside 0 to 100`);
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

/** What a rebuild changes, for the reviewer: foods added, removed, re-figured; aliases changed. */
export const diffTables = (before: FoodsFile | null, after: FoodsFile): string[] => {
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
});

const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
};

const main = () => {
    const before = fs.existsSync(TABLE_FILE) ? readJson<FoodsFile>(TABLE_FILE) : null;
    if (process.argv.includes("--check")) {
        if (!before) throw new Error(`${TABLE_FILE} is missing`);
        const problems = checkTable(before, readHandMade().recipes);
        problems.forEach((p) => console.error(`✗ ${p}`));
        console.log(`${before.foods.length} foods, ${Object.keys(before.aliases).length} aliases, ${problems.length} problems`);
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
    const { table, problems, leftOut } = buildTable({
        fndds: { file: fnddsFile, foods: readJson<{ SurveyFoods: FdcFood[] }>(fnddsFile).SurveyFoods },
        sr: { file: srFile, foods: readJson<{ SRLegacyFoods: FdcFood[] }>(srFile).SRLegacyFoods },
        ...readHandMade(),
    });
    if (problems.length) {
        problems.forEach((p) => console.error(`✗ ${p}`));
        console.error(`${problems.length} problems; ${path.basename(TABLE_FILE)} not written`);
        process.exitCode = 1;
        return;
    }
    leftOut.forEach((line) => console.log(`left out: ${line}`));
    diffTables(before, table).forEach((line) => console.log(line));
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
