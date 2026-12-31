import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR } from "../../test/node";
import type { MealItemBody, NutrientKey } from "@snack-n-sweat/types";

const { dayNutrients, itemNutrients, mealNutrients } = require("./nutrients") as typeof import("./nutrients");
const { DEFAULT_KIND, NUTRIENTS, NUTRIENT_KEYS } = require("../nutrients/list") as typeof import("../nutrients/list");
type ItemNutrients = import("./nutrients").ItemNutrients;
type OwnFigure = import("./nutrients").OwnFigure;

// snw-api's files, read as text so no import crosses (the boundary test forbids one).
const api = (...parts: string[]) => readFileSync(join(ROOT_DIR, "..", "snw-api", "src", ...parts), "utf8");
const below = (code: string, lastImport: RegExp) => {
  const at = code.search(lastImport);
  assert.ok(at >= 0, "the import line is there");
  return code.slice(code.indexOf("\n", at) + 1);
};

test("the preview math is the server's, word for word below the imports", () => {
  const server = below(api("services", "nutrients.ts"), /^import \{ NUTRIENT_KEYS \} from "\.\.\/data\/nutrients";$/m);
  const app = below(readFileSync(join(ROOT_DIR, "lib", "food", "nutrients.ts"), "utf8"), /^import \{ NUTRIENT_KEYS \} from "@\/lib\/nutrients\/list";$/m);
  assert.equal(app, server);
});

test("the app's nutrient list is snw-api's: keys, names, units, tiers and decimals, in the table's order", () => {
  const rows = [...api("data", "nutrients.ts").matchAll(/^\s+n\("(\w+)", "([^"]+)", "([^"]+)", "\d+", (\d), (\d), [\d_]+\),$/gm)]
    .map((m) => ({ key: m[1], name: m[2], unit: m[3], tier: Number(m[4]), digits: Number(m[5]) }));
  assert.equal(rows.length, 33);
  assert.deepEqual(NUTRIENTS, rows);
});

test("the app's default target kinds are snw-api's DEFAULT_KIND, one per nutrient (SNW-113)", () => {
  const block = api("data", "nutrients.ts").match(/export const DEFAULT_KIND[^=]*= \{([^}]+)\};/);
  assert.ok(block, "snw-api's map is there");
  const server = Object.fromEntries([...block[1].matchAll(/(\w+): "(reach|limit)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(Object.keys(server), [...NUTRIENT_KEYS], "every nutrient, in the table's order");
  assert.deepEqual({ ...DEFAULT_KIND }, server);
  assert.deepEqual(NUTRIENT_KEYS.filter((k) => DEFAULT_KIND[k] === "limit"), ["carb", "fat", "sug", "sat", "na", "chol", "mufa", "pufa", "caf", "alc"]);
});

// The server's own cases file (SNW-67 design 16): the same inputs must give the same figures here.
type Values = { n?: Record<string, number>; nAll?: number };
type Expect = Values & { miss?: Record<string, number>; missAll?: number; untracked?: string; meals?: number; trackedMeals?: number };
type Cases = {
  foods: Record<string, { kcal100: number } & Values>;
  items: { why: string; item: MealItemBody; own?: Record<string, OwnFigure>; expect: Expect }[];
  meals: { why: string; items: (Values | { untracked: string })[]; expect: Expect }[];
  days: { why: string; meals: Parameters<typeof dayNutrients>[0]; expect: Expect }[];
};
const cases = JSON.parse(api("services", "nutrients.cases.json")) as Cases;
const all = (v: number | undefined): Record<string, number> => (v === undefined ? {} : Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, v])));
const values = (v: Values) => ({ ...all(v.nAll), ...v.n });
const missOf = (e: Expect) => Object.fromEntries(Object.entries({ ...all(e.missAll), ...e.miss }).filter(([, c]) => c !== 0));
const foods = Object.fromEntries(
  Object.entries(cases.foods).map(([id, f]) => {
    const known = values(f);
    return [id, f.n || f.nAll !== undefined ? { kcal100: f.kcal100, n: NUTRIENT_KEYS.map((k: NutrientKey) => known[k] ?? null) } : { kcal100: f.kcal100 }];
  }),
);
const itemOf = (v: Values | { untracked: string }): ItemNutrients => ("untracked" in v ? (v as ItemNutrients) : { n: values(v) });

test("the server's cases give the same figures on the phone", () => {
  assert.ok(cases.items.length >= 20 && cases.meals.length >= 4 && cases.days.length >= 3);
  for (const c of cases.items) {
    const want = c.expect.untracked ? { untracked: c.expect.untracked } : { n: values(c.expect) };
    assert.deepEqual(itemNutrients(c.item, (id) => foods[id], (key) => c.own?.[key]), want, c.why);
  }
  for (const c of cases.meals) assert.deepEqual(mealNutrients(c.items.map(itemOf)), { n: values(c.expect), miss: missOf(c.expect) }, c.why);
  for (const c of cases.days) {
    assert.deepEqual(dayNutrients(c.meals), { n: values(c.expect), miss: missOf(c.expect), meals: c.expect.meals, trackedMeals: c.expect.trackedMeals }, c.why);
  }
});
