// When two meals are "the same" (small-features design 3.4): the same items by name, quantity and
// unit, in any order; kcal and the typed text don't count. shortcut: the app keeps its own copy
// (lib/food/signature.ts) with the same test cases, until a runtime package is shared.
import { normalizeName } from "./findFood";

export const mealSignature = (items: { name: string; qty: number; unit: string }[]): string =>
    items
        .map((i) => `${normalizeName(i.name)}|${i.qty}|${normalizeName(i.unit)}`)
        .sort()
        .join(";");
