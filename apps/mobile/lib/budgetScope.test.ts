import { test } from "node:test";
import assert from "node:assert/strict";
import { asksScope, createBody, defaultScope, editBody, kindOf, scopeLabels, scopeNote, sourceLine, undoFor } from "./budgetScope";

const money = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
const row = (kind: "month" | "repeating" | "override" | undefined, month = "2026-11", limit = 1_000_000, extra: Record<string, unknown> = {}) => ({
  budget: { _id: "b1", month, limit, repeat: kind === "repeating", endMonth: null, ...extra },
  ...(kind ? { kind } : {}),
  ...(kind === "override" ? { usualLimit: 1_000_000 } : {}),
});

test("each row says where its limit comes from, in the mockup's words", () => {
  assert.equal(sourceLine(row("repeating"), "2026-12", money), "Every month since Nov");
  assert.equal(sourceLine(row("repeating", "2025-11"), "2026-12", money), "Every month since Nov 2025");
  assert.equal(sourceLine(row("repeating", "2026-09", 1, { endMonth: "2027-02" }), "2026-12", money), "Every month since Sep, until Feb 2027");
  // A repeating budget changed "from December on" in its own second month ends in its first.
  assert.equal(sourceLine(row("repeating", "2026-11", 1, { endMonth: "2026-11" }), "2026-11", money), "November only");
  assert.equal(sourceLine(row("override", "2026-12", 1_500_000), "2026-12", money), "December only · usually ₹10,000.00");
  assert.equal(sourceLine(row("month", "2026-09", 500_000), "2026-09", money), "September only");
  // An older API sends no kind: a one-month budget.
  assert.equal(kindOf(row(undefined)), "month");
  assert.equal(sourceLine(row(undefined, "2026-12"), "2026-12", money), "December only");
});

test("'Use … for' shows in the current month, for a new budget, and for an edit once the limit changed", () => {
  assert.equal(asksScope({ closed: false, isEdit: false, changed: false }), true);
  assert.equal(asksScope({ closed: false, isEdit: true, changed: false }), false);
  assert.equal(asksScope({ closed: false, isEdit: true, changed: true }), true);
  assert.equal(asksScope({ closed: true, isEdit: true, changed: true }), false);
  assert.equal(asksScope({ closed: true, isEdit: false, changed: false }), false);
  // New budgets repeat by default (4.1); one-month budgets and overrides stay one-month.
  assert.equal(defaultScope(null), "onward");
  assert.equal(defaultScope(row("repeating")), "onward");
  assert.equal(defaultScope(row("month")), "month");
  assert.equal(defaultScope(row("override")), "month");
  assert.deepEqual(scopeLabels("2026-12"), { month: "December only", onward: "December on" });
  assert.equal(scopeNote("month", "2026-12", { isEdit: true, usual: "₹10,000.00" }), "January goes back to ₹10,000.00. November and earlier keep what they had.");
  assert.equal(scopeNote("onward", "2026-12", { isEdit: true, usual: "₹10,000.00" }), "November and earlier keep what they had.");
  assert.equal(scopeNote("month", "2026-12", { isEdit: false, usual: null }), "Just for December. January starts with no budget.");
});

test("each choice sends the body the 2.9.0 API reads, and a past month is that month alone", () => {
  assert.deepEqual(createBody("c", "2026-12", 100, "onward", false), { category: "c", month: "2026-12", limit: 100, repeat: true });
  assert.deepEqual(createBody("c", "2026-12", 100, "month", false), { category: "c", month: "2026-12", limit: 100 });
  assert.deepEqual(createBody("c", "2026-09", 100, "onward", true), { category: "c", month: "2026-09", limit: 100 });
  assert.deepEqual(editBody(row("repeating"), "2026-12", 5, "onward", false), { limit: 5, scope: "onward", month: "2026-12" });
  assert.deepEqual(editBody(row("repeating"), "2026-12", 5, "month", false), { limit: 5, scope: "month", month: "2026-12" });
  assert.deepEqual(editBody(row("repeating"), "2026-10", 5, "onward", true), { limit: 5, scope: "month", month: "2026-10" });
  // A one-month budget kept as one sends the plain PATCH.
  assert.deepEqual(editBody(row("month", "2026-12"), "2026-12", 5, "month", false), { limit: 5 });
  assert.deepEqual(editBody(row("month", "2026-12"), "2026-12", 5, "onward", false), { limit: 5, scope: "onward", month: "2026-12" });
});

test("Undo sends the old limit back with the same scope, or removes the override the edit made", () => {
  assert.deepEqual(undoFor(row("repeating"), { scope: "onward", month: "2026-12" }, "b1"), { kind: "patch", path: "/budgets/b1", previous: { limit: 1_000_000, scope: "onward", month: "2026-12" } });
  assert.deepEqual(undoFor(row("repeating"), { scope: "month", month: "2026-12" }, "o1"), { kind: "delete", path: "/budgets/o1" });
  assert.deepEqual(undoFor(row("month", "2026-12", 300), {}, "b1"), { kind: "patch", path: "/budgets/b1", previous: { limit: 300 } });
  assert.equal(undoFor(row("month"), { scope: "onward", month: "2026-12" }, "b1"), null);
  assert.equal(undoFor(row("override"), { scope: "onward", month: "2026-12" }, "b1"), null);
});
