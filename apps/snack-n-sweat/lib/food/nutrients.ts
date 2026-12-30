// The server's nutrient math (snw-api src/services/nutrients.ts), copied verbatim below the
// imports so the phone can preview a meal's figures before it is saved and add a queued meal to
// Today's card (SNW-67 design 10.5). Only a preview: the server works out the saved figures from
// its own table and never reads these. lib/food/nutrients.test.ts checks the copy matches the
// server's text and runs the server's cases file against it.

import type { DayNutrients, MealItemBody, MealNutrients, NutrientMiss, Nutrients, NutrientUntracked } from "@snack-n-sweat/types";
import { NUTRIENT_KEYS } from "@/lib/nutrients/list";

/** A table food as the math needs it: per-100 g values in NUTRIENTS order, null = not known. */
export type TableFood = { kcal100: number; n?: (number | null)[] };
/** A user's own figure for a dish; nutrients per unit in 1/1000 units. */
export type OwnFigure = { kcalPerUnit: number; nutrientsPerUnit?: Nutrients | null };

export type ItemNutrients = { n: Nutrients } | { untracked: NutrientUntracked };

/** An item whose kcal is this far from the table's is taken as typed by hand. */
export const KCAL_TOLERANCE = 1;

const kcalMatches = (sent: number, expected: number) => Math.abs(sent - Math.round(expected)) <= KCAL_TOLERANCE;

// An own figure keeps whole kcal per unit, rounded from the kcal typed for `qty` of the dish, so the
// meal it was saved from can sit up to half a kcal per unit away (5 ladoo at 102 kcal is 20 each).
const ownKcalMatches = (sent: number, figure: OwnFigure, qty: number) =>
    Math.abs(sent - figure.kcalPerUnit * qty) <= Math.max(KCAL_TOLERANCE, qty / 2);

export const itemNutrients = (
    item: MealItemBody,
    food: (id: string) => TableFood | undefined,
    own: (key: string) => OwnFigure | undefined = () => undefined,
): ItemNutrients => {
    if (item.source === "guess") return { untracked: "guess" };
    if (item.source === "mine") {
        const figure = item.foodId?.startsWith("mine:") ? own(item.foodId.slice(5)) : undefined;
        const per = figure?.nutrientsPerUnit;
        if (!figure || !per || !Object.keys(per).length || !ownKcalMatches(item.kcal, figure, item.qty)) return { untracked: "noFigures" };
        const n: Nutrients = {};
        for (const k of NUTRIENT_KEYS) {
            const v = per[k];
            if (typeof v === "number") n[k] = Math.round(v * item.qty);
        }
        return { n };
    }
    const f = item.foodId ? food(item.foodId) : undefined;
    if (!f?.n) return { untracked: "noFigures" };
    if (!kcalMatches(item.kcal, (f.kcal100 * item.grams) / 100)) return { untracked: "edited" };
    const n: Nutrients = {};
    NUTRIENT_KEYS.forEach((k, i) => {
        const v = f.n![i];
        // per 100 g × grams ÷ 100 × 1000
        if (typeof v === "number") n[k] = Math.round(v * item.grams * 10);
    });
    return { n };
};

/** The meal's sum of what its items know, and per nutrient how many items lack it. */
export const mealNutrients = (items: ItemNutrients[]): MealNutrients => {
    const n: Nutrients = {};
    const miss: NutrientMiss = {};
    for (const k of NUTRIENT_KEYS) {
        let lacking = 0;
        for (const it of items) {
            const v = "n" in it ? it.n[k] : undefined;
            if (v === undefined) lacking += 1;
            else n[k] = (n[k] ?? 0) + v;
        }
        if (lacking) miss[k] = lacking;
    }
    return { n, miss };
};

/**
 * A stored meal's nutrients, or null when it was saved before them. A meal whose items carry none
 * counts as that too: a server from before nutrients that edits the items leaves the meal's own
 * figures behind, and they no longer match its items (design 12.5).
 */
export const savedNutrients = <T>(m: { nutrients?: T | null; items: { nutrients?: unknown }[] }): T | null =>
    m.nutrients && m.items.some((i) => i.nutrients) ? m.nutrients : null;

type StoredMeal = { nutrients?: { n?: Nutrients; miss?: NutrientMiss } | null; items: { nutrients?: unknown }[] };

/** A day from its meals. A meal with no nutrients (saved before them) lacks every one. */
export const dayNutrients = (stored: StoredMeal[]): Omit<DayNutrients, "targets"> => {
    const meals = stored.map(savedNutrients);
    const n: Nutrients = {};
    const miss: NutrientMiss = {};
    for (const k of NUTRIENT_KEYS) {
        let full = 0;
        for (const m of meals) {
            const v = m?.n?.[k];
            if (v === undefined) continue;
            n[k] = (n[k] ?? 0) + v;
            if (!m?.miss?.[k]) full += 1;
        }
        if (full < meals.length) miss[k] = meals.length - full;
    }
    const trackedMeals = meals.filter((m) => Object.keys(m?.n ?? {}).length > 0).length;
    return { n, miss, meals: meals.length, trackedMeals };
};
