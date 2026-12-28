// The food search (design 5.4), pure and dependency-free so the app can keep a verbatim copy
// (the types come from @snack-n-sweat/types). findFood is the meal lookup (one item name → its foods, or
// nothing); searchFoods is the dish picker's list. Both read the same FoodTable.

import type { Food, FoodTable, MyFood } from "@snack-n-sweat/types";

const STOP = new Set(["or", "and", "with", "of", "ns", "nfs", "as", "to", "the", "a", "plain"]);

/** Lower case, accents and punctuation gone, single spaces. Alias keys are stored this way. */
export const normalizeName = (s: string): string =>
    s
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

const singularWord = (w: string): string => {
    if (w.length <= 3 || w.endsWith("ss")) return w;
    if (w.endsWith("ies")) return `${w.slice(0, -3)}y`;
    if (/(ches|shes|xes|oes)$/.test(w)) return w.slice(0, -2);
    return w.endsWith("s") ? w.slice(0, -1) : w;
};

/** "2 rotis" is parsed to "rotis"; the table says "roti". */
export const singularName = (s: string): string => s.split(" ").map(singularWord).join(" ");

const tokens = (s: string): string[] => normalizeName(s).split(" ").filter((t) => t && !STOP.has(t));

export interface FoodIndex {
    table: FoodTable;
    byId: Map<string, Food>;
    /** Each food's name tokens, in table order (USDA FNDDS first, so it wins a tie). */
    names: { food: Food; tokens: Set<string>; first: string; size: number }[];
    aliasKeys: string[];
}

export const indexFoods = (table: FoodTable): FoodIndex => {
    const byId = new Map(table.foods.map((f) => [f.id, f]));
    const names = table.foods.map((food) => {
        const t = tokens(food.name);
        return { food, tokens: new Set(t), first: t[0] ?? "", size: t.length };
    });
    return { table, byId, names, aliasKeys: Object.keys(table.aliases).sort() };
};

export type FoodHit =
    | { via: "mine"; myFood: MyFood }
    | { via: "alias" | "name"; foods: Food[] };

const aliasFoods = (index: FoodIndex, key: string): Food[] | null => {
    const ids = index.table.aliases[key];
    if (!ids) return null;
    const foods = ids.map((id) => index.byId.get(id)).filter((f): f is Food => !!f);
    return foods.length === ids.length ? foods : null;
};

const hasToken = (set: Set<string>, t: string) => set.has(t) || set.has(`${t}s`) || set.has(`${t}es`);

/** Foods whose name holds every query word, best first: the first word leading, then shorter names. */
const byName = (index: FoodIndex, query: string, limit: number): Food[] => {
    const q = tokens(query);
    if (q.length === 0) return [];
    const ranked: { food: Food; score: number; order: number }[] = [];
    index.names.forEach((n, order) => {
        if (!q.every((t) => hasToken(n.tokens, t))) return;
        const score = (n.first === q[0] ? 0.15 : 0) - 0.02 * n.size;
        ranked.push({ food: n.food, score, order });
    });
    ranked.sort((a, b) => b.score - a.score || a.order - b.order);
    return ranked.slice(0, limit).map((r) => r.food);
};

/**
 * One item name → the user's own figure, the alias's foods (two for a combined dish), or the
 * best food holding every word of the name. Null rather than a near miss: an unknown dish opens
 * as "Pick a dish", which is better than a wrong figure.
 */
export const findFood = (query: string, index: FoodIndex, mine: MyFood[] = []): FoodHit | null => {
    const exact = normalizeName(query);
    if (!exact) return null;
    const forms = [...new Set([exact, singularName(exact)])];
    for (const form of forms) {
        const own = mine.find((m) => normalizeName(m.key) === form);
        if (own) return { via: "mine", myFood: own };
    }
    for (const form of forms) {
        const foods = aliasFoods(index, form);
        if (foods) return { via: "alias", foods };
    }
    const [best] = byName(index, singularName(exact), 1);
    return best ? { via: "name", foods: [best] } : null;
};

/** The dish picker: exact alias, alias prefix (recipes are aliases too), then names. Top `limit`. */
export const searchFoods = (query: string, index: FoodIndex, limit = 20): Food[] => {
    const q = singularName(normalizeName(query));
    if (!q) return [];
    const out = new Map<string, Food>();
    const add = (foods: Food[] | null) => foods?.forEach((f) => out.size < limit && out.set(f.id, f));
    add(aliasFoods(index, q));
    for (const key of index.aliasKeys) {
        if (out.size >= limit) break;
        if (key !== q && key.startsWith(q)) add(aliasFoods(index, key));
    }
    if (out.size < limit) add(byName(index, q, limit));
    return [...out.values()];
};
