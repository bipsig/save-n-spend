import { test } from "node:test";
import assert from "node:assert/strict";
import { coveringRepeat, covers, resolveBudgets, shiftMonth, type BudgetRow } from "./budgetMath";

const row = (category: string, month: string, limit: number, repeat?: boolean, endMonth: string | null = null): BudgetRow & { id: string } =>
    ({ id: `${category}:${month}:${repeat ? "r" : "m"}`, category, month, limit, ...(repeat === undefined ? {} : { repeat }), endMonth });

const at = (rows: ReturnType<typeof row>[], month: string) =>
    resolveBudgets(rows, month).map((r) => [String(r.row.category), r.row.limit, r.kind, r.usualLimit ?? null]);

test("months step across year ends", () => {
    assert.equal(shiftMonth("2026-12", 1), "2027-01");
    assert.equal(shiftMonth("2027-01", -1), "2026-12");
    assert.equal(shiftMonth("2026-03", -14), "2025-01");
});

test("a repeating budget covers its start month and every later one, not earlier ones", () => {
    const rows = [row("food", "2026-11", 1_000_000, true)];
    assert.deepEqual(at(rows, "2026-10"), []);
    assert.deepEqual(at(rows, "2026-11"), [["food", 1_000_000, "repeating", null]]);
    assert.deepEqual(at(rows, "2026-12"), [["food", 1_000_000, "repeating", null]]);
    assert.deepEqual(at(rows, "2030-06"), [["food", 1_000_000, "repeating", null]]);
});

test("a one-month budget, with repeat false or missing (saved before 2.9.0), covers its month only", () => {
    const rows = [row("lunch", "2026-09", 500_000), row("shop", "2026-11", 1_000_000, false)];
    assert.deepEqual(at(rows, "2026-09"), [["lunch", 500_000, "month", null]]);
    assert.deepEqual(at(rows, "2026-10"), []);
    assert.deepEqual(at(rows, "2026-11"), [["shop", 1_000_000, "month", null]]);
    assert.deepEqual(at(rows, "2026-12"), []);
});

test("a one-month row overrides the repeating one in its month and names the usual limit", () => {
    const rows = [row("shop", "2026-11", 1_000_000, true), row("shop", "2026-12", 1_500_000, false)];
    assert.deepEqual(at(rows, "2026-11"), [["shop", 1_000_000, "repeating", null]]);
    assert.deepEqual(at(rows, "2026-12"), [["shop", 1_500_000, "override", 1_000_000]]);
    assert.deepEqual(at(rows, "2027-01"), [["shop", 1_000_000, "repeating", null]]);
    // In its own start month too (the 2.9.0 index allows both rows there).
    assert.deepEqual(at([row("shop", "2026-12", 1_000_000, true), row("shop", "2026-12", 2_000_000, false)], "2026-12"), [["shop", 2_000_000, "override", 1_000_000]]);
});

test("an ended repeating budget stops after its end month; the latest start wins where two overlap", () => {
    const rows = [row("food", "2026-09", 800_000, true, "2026-11"), row("food", "2026-12", 1_200_000, true)];
    assert.deepEqual(at(rows, "2026-08"), []);
    assert.deepEqual(at(rows, "2026-09"), [["food", 800_000, "repeating", null]]);
    assert.deepEqual(at(rows, "2026-11"), [["food", 800_000, "repeating", null]]);
    assert.deepEqual(at(rows, "2026-12"), [["food", 1_200_000, "repeating", null]]);
    assert.deepEqual(at([row("a", "2026-01", 1, true, "2026-01")], "2026-02"), []);
    const overlap = [row("food", "2026-01", 100, true), row("food", "2026-06", 200, true)];
    assert.equal(coveringRepeat(overlap, "2026-05")?.limit, 100);
    assert.equal(coveringRepeat(overlap, "2026-06")?.limit, 200);
    assert.equal(covers(overlap[0], "2026-06"), true);
});

test("each category resolves on its own", () => {
    const rows = [row("food", "2026-11", 10, true), row("shop", "2026-12", 20, false), row("lunch", "2026-09", 30)];
    assert.deepEqual(at(rows, "2026-12"), [["food", 10, "repeating", null], ["shop", 20, "month", null]]);
});
