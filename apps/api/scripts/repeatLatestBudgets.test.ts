import { test } from "node:test";
import assert from "node:assert/strict";
import { planMoves, refuseProduction, type Row } from "./repeatLatestBudgets";

const r = (category: string, month: string, repeat?: boolean): Row => ({ _id: `${category}-${month}`, category, month, limit: 1_000_000, ...(repeat === undefined ? {} : { repeat }) });

test("4.2 (a): the latest budget per category repeats when it is for last month or this month", () => {
    // Sagnik's budgets on the dev copy, run on 3 Dec.
    const rows = [r("lunch", "2026-09"), r("food", "2026-10"), r("food", "2026-11"), r("shop", "2026-11")];
    assert.deepEqual(planMoves(rows, "2026-12").map((m) => m._id), ["food-2026-11", "shop-2026-11"]);
    // This month's own budget is the latest.
    assert.deepEqual(planMoves([r("food", "2026-11"), r("food", "2026-12")], "2026-12").map((m) => m._id), ["food-2026-12"]);
    // Two months back: stays a one-month budget.
    assert.deepEqual(planMoves([r("food", "2026-10")], "2026-12"), []);
    // Across a year end.
    assert.deepEqual(planMoves([r("food", "2026-12")], "2027-01").map((m) => m._id), ["food-2026-12"]);
});

test("4.2 is idempotent: a category with a repeating budget is left alone", () => {
    const once = [r("food", "2026-10"), r("food", "2026-11", true)];
    assert.deepEqual(planMoves(once, "2026-12"), []);
    assert.deepEqual(planMoves([r("food", "2026-11", true), r("food", "2026-12", false)], "2026-12"), []);
});

test("4.2 refuses to run with NODE_ENV=production", () => {
    assert.throws(() => refuseProduction({ NODE_ENV: "production" }), /NODE_ENV=production/);
    assert.doesNotThrow(() => refuseProduction({ NODE_ENV: "development" }));
    assert.doesNotThrow(() => refuseProduction({}));
});
