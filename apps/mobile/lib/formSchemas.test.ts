import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accountFormSchema, categoryFormSchema, errorScrollY, fieldProblems, firstFormError, settleFormSchema, tripExpenseFormSchema, tripFormSchema,
} from "./formSchemas";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/formSchemas.test.ts

const money = (p: number) => `₹${(p / 100).toFixed(2)}`;

test("category: a name is needed", () => {
  assert.deepEqual(fieldProblems(categoryFormSchema, { name: "  " }), { name: "Give the category a name" });
  assert.deepEqual(fieldProblems(categoryFormSchema, { name: "Pets" }), {});
});

test("trip: every problem at once, each on its own field", () => {
  const d = (n: number) => new Date(Date.UTC(2026, 10, n));
  assert.deepEqual(fieldProblems(tripFormSchema, { name: "", start: d(10), end: d(9) }), {
    name: "Give the trip a name.",
    end: "The trip can't end before it starts.",
  });
  assert.deepEqual(fieldProblems(tripFormSchema, { name: "Goa", start: d(10), end: d(10) }), {});
});

test("trip expense: amount, name, split and payer, all at once", () => {
  const schema = tripExpenseFormSchema(money);
  assert.deepEqual(fieldProblems(schema, { title: " ", cost: 0, shares: [], paidByMe: true, paidFrom: null }), {
    title: "Give it a name.",
    cost: "Enter the amount.",
    shares: "Tick who it's split between.",
    paidFrom: "Pick the account you paid from.",
  });
  assert.deepEqual(fieldProblems(schema, { title: "Dinner", cost: 300_000, shares: [{ amount: 100_000 }, { amount: 140_000 }], paidByMe: false, paidFrom: null }), {
    shares: "The shares add up to ₹2400.00 — they need to make ₹3000.00.",
  });
  assert.deepEqual(fieldProblems(schema, { title: "Dinner", cost: 300_000, shares: [{ amount: 150_000 }, { amount: 150_000 }], paidByMe: true, paidFrom: "a1" }), {});
});

test("trip expense: a custom share that isn't an amount is named under the shares, not counted as 0", () => {
  const schema = tripExpenseFormSchema(money);
  // The other share already covers the cost, so counting the typo as 0 would have saved it.
  assert.deepEqual(fieldProblems(schema, { title: "Dinner", cost: 300_000, shares: [{ amount: 300_000 }, { amount: Number.NaN }], paidByMe: false, paidFrom: null }), {
    shares: "A share isn't an amount. Fix it, or enter 0.",
  });
  assert.deepEqual(fieldProblems(schema, { title: "Dinner", cost: 300_000, shares: [{ amount: 300_000 }, { amount: 0 }], paidByMe: false, paidFrom: null }), {});
});

test("settle: an amount and an account", () => {
  assert.deepEqual(fieldProblems(settleFormSchema, { amount: Number.NaN, account: null }), { amount: "Enter the amount.", account: "Pick the account." });
  assert.deepEqual(fieldProblems(settleFormSchema, { amount: 500, account: "a1" }), {});
});

test("account: name and every amount field checked together", () => {
  const blank = { name: "HDFC", opening: "", actual: "", isInvestment: false, worth: "", invested: "" };
  assert.deepEqual(fieldProblems(accountFormSchema, blank), {});
  assert.deepEqual(fieldProblems(accountFormSchema, { ...blank, name: "", opening: "abc", actual: "-1" }), {
    name: "Give the account a name",
    opening: "Enter the opening balance as a number, or leave it blank for zero.",
    actual: "Enter the balance as a number, or leave it blank to keep the one you have.",
  });
  assert.deepEqual(fieldProblems(accountFormSchema, { ...blank, worth: "x", invested: "y" }), {});
  assert.deepEqual(fieldProblems(accountFormSchema, { ...blank, isInvestment: true, worth: "x", invested: "1" }), { worth: "Enter amounts as numbers, or leave them blank." });
});

test("account: amounts are read like every other money field", () => {
  const blank = { name: "HDFC", opening: "", actual: "", isInvestment: true, worth: "", invested: "" };
  // Grouped, with ₹, zero and blank: all fine (the old Number() refused the first three).
  for (const text of ["1,50,000", "₹ 52,400.50", "12,5", "0", " 12.5 ", ""]) {
    assert.deepEqual(fieldProblems(accountFormSchema, { ...blank, opening: text, actual: text, worth: text, invested: text }), {}, JSON.stringify(text));
  }
  // Not one amount: refused on every field (the old Number() took "1e3" as ₹1,000 and "12.345" as ₹12.35).
  for (const text of ["1.2.3", "1e3", "12.345", "0x10", "-5", "abc"]) {
    assert.deepEqual(Object.keys(fieldProblems(accountFormSchema, { ...blank, opening: text, actual: text, worth: text, invested: text })), ["opening", "actual", "worth", "invested"], JSON.stringify(text));
  }
});

test("a failed save goes to the first field in screen order that has a problem (SNS-351)", () => {
  const order = ["amount", "title", "category"] as const;
  assert.deepEqual(firstFormError(order, { category: { message: "Select a category" } }), { name: "category", message: "Select a category" });
  assert.deepEqual(
    firstFormError(order, { category: { message: "Select a category" }, title: { message: "Title is required" } }),
    { name: "title", message: "Title is required" },
  );
  // A field the screen doesn't list, or one with no message, is passed over.
  assert.equal(firstFormError(order, { note: { message: "x" }, title: {} }), null);
  assert.equal(firstFormError(order, {}), null);
});

test("a failed Save shows a field that fits whole, and a taller one up to its message (SNS-369, SNS-370)", () => {
  // Fits: its bottom, where the message is, at the window's bottom.
  assert.equal(errorScrollY({ y: 300, height: 80 }, 100), 280);
  assert.equal(errorScrollY({ y: 10, height: 50 }, 100), 0);
  // Taller than the window: its message's bottom at the window's bottom.
  assert.equal(errorScrollY({ y: 300, height: 110 }, 97), 313);
});

test("a failed Save always shows the message, even when the field is taller than the window", () => {
  // Category at the default size on an SE, opened from the Home add button: FieldRow 64 + gap 6 +
  // "Select a category" 16 in a 71 pt window. The message ends at the window's bottom (PR #56 check B1).
  const category = { y: 250, height: 64 + 6 + 16 };
  const y = errorScrollY(category, 71);
  assert.ok(category.y + category.height - y <= 71, "the message's bottom is in the window");
  assert.equal(y, 265);
  // AX5 on an SE, from the trees: a 255 pt window; the category (133 + 6 + 31) and the title
  // (67 + 6 + 31, then chips 8 + 47) both fit, so each ends at the window's bottom, whole.
  assert.equal(errorScrollY({ y: 500, height: 133 + 6 + 31 }, 255), 500 + 170 - 255);
  assert.equal(errorScrollY({ y: 0, height: 67 + 6 + 31 + 8 + 47, messageBottom: 104 }, 255), 0);
  assert.equal(errorScrollY({ y: 300, height: 159, messageBottom: 104 }, 255), 300 + 159 - 255);
  // The title with its suggestion chips under the message: the message, not the chips, ends the view.
  assert.equal(errorScrollY({ y: 10, height: 45 + 6 + 16 + 8 + 38, messageBottom: 45 + 6 + 16 }, 50), 10 + 67 - 50);
});

