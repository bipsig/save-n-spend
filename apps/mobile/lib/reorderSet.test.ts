import { test } from "node:test";
import assert from "node:assert/strict";
import { categorySetOrder, wholeOrder } from "./reorderSet";

// Run from apps/mobile: npm test

const rows = (...ids: string[]) => ids.map((_id) => ({ _id }));

test("an account in its Undo window is sent in the slot it held (gaps row 323)", () => {
  // "cash" is hidden on screen while its delete can still be undone; the server still has it.
  assert.deepEqual(wholeOrder(rows("bank", "cash", "card", "sip"), ["sip", "bank", "card"]), ["sip", "cash", "bank", "card"]);
});

test("an id the list doesn't hold is sent as given, for the server to refuse", () => {
  assert.deepEqual(wholeOrder(rows("bank", "cash"), ["cash", "gone"]), ["cash", "gone"]);
});

const cats = [
  { _id: "food", kind: "expense", parent: null },
  { _id: "groceries", kind: "expense", parent: "food" },
  { _id: "dining", kind: "expense", parent: "food" },
  { _id: "travel", kind: "expense", parent: null },
  { _id: "rent", kind: "expense", parent: null },
  { _id: "salary", kind: "income", parent: null },
];

test("a top-level drag while a parent is in its Undo window sends the whole top set, without the parent's children", () => {
  // "food" is pending: its children show at top level and ride along in the drag.
  const sent = categorySetOrder(cats, ["rent", "groceries", "travel", "dining"], new Set(["food"]));
  assert.deepEqual(sent, ["food", "rent", "travel"]);
});

test("a child drag sends the parent's whole child set, with a pending child in its slot", () => {
  assert.deepEqual(categorySetOrder(cats, ["dining"], new Set(["groceries"])), ["groceries", "dining"]);
  assert.deepEqual(categorySetOrder(cats, ["dining", "groceries"], new Set()), ["dining", "groceries"]);
});
