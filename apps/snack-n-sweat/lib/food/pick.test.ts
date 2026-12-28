import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPick } from "./pick";
import type { DraftItem } from "./items";

const row = (key: string, name: string, extra: Partial<DraftItem> = {}): DraftItem =>
  ({ key, name, foodId: null, source: "usda", qty: 1, unit: "piece", grams: 40, kcal: 100, ...extra });

test("a pick for a row replaces it in place; a pick for a new row is added at the end", () => {
  const rows = [row("a", "roti"), row("b", "unicorn cake", { unmatched: true }), row("c", "rice")];
  const picked = row("p", "cake");
  assert.deepEqual(applyPick(rows, "b", picked).map((r) => r.name), ["roti", "cake", "rice"]);
  assert.deepEqual(applyPick(rows, "new", picked).map((r) => r.name), ["roti", "unicorn cake", "rice", "cake"]);
});
