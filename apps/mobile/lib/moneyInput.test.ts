import { test } from "node:test";
import assert from "node:assert/strict";
import { amountTextSchema, parseMoney } from "./format/moneyInput";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/moneyInput.test.ts

test("typed amounts become whole paise", () => {
  const good: [string, number][] = [
    ["1250", 125000],
    ["1250.5", 125050],
    ["1,250.50", 125050],
    ["52,400", 5240000],
    ["₹ 1,50,000.50", 15000050],
    ["₹500", 50000],
    ["1,234,567", 123456700],
    ["12,34,56,789.99", 12345678999],
    ["19.99", 1999],
    ["0.1", 10],
    [".5", 50],
    ["0", 0],
    ["0.00", 0],
    [" 12 ", 1200],
    // Add transaction's keypad leaves a dot while the decimals are still to come.
    ["12.", 1200],
    ["999999999", 99999999900],
    ["1,000", 100000],
    // A comma keyboard's decimal: ",d" or ",dd" at the end is never Indian or Western grouping.
    ["12,5", 1250],
    ["12,50", 1250],
  ];
  for (const [text, paise] of good) assert.equal(parseMoney(text), paise, JSON.stringify(text));
});

test("anything else is NaN, never a different amount", () => {
  const bad = [
    "1.2.3", "99.999", "1,2,3", "-5", "+5", "abc", "12abc", "1e5", "Infinity", "0x10",
    ".", ",", "1,,000", "1,000,", ",500", "12,3456", "1,234,56", "1.234,50", "12,5.5",
    "99999999999999999",
  ];
  for (const text of bad) assert.ok(Number.isNaN(parseMoney(text)), JSON.stringify(text));
});

// The amount fields open a number pad, but pasted text and an external keyboard can still bring letters.
test("letters, words and other digit scripts are NaN", () => {
  const letters = [
    "a", "abc", "Rs 500", "Rs. 500", "INR 500", "500 rupees", "five hundred", "₹five",
    "12a", "a12", "12.5a", "1O0", "l00", "1,2a0",
    "१२३", "١٢٣", "１２３",
  ];
  for (const text of letters) assert.ok(Number.isNaN(parseMoney(text)), JSON.stringify(text));
});

test("a blank field is NaN, as before", () => {
  for (const text of ["", "   ", "₹", "₹ "]) assert.ok(Number.isNaN(parseMoney(text)), JSON.stringify(text));
});

test("`blank` says what a blank field counts as; a typo stays NaN", () => {
  for (const text of ["", "   ", "₹ "]) assert.equal(parseMoney(text, { blank: 0 }), 0, JSON.stringify(text));
  assert.equal(parseMoney("1,250.50", { blank: 0 }), 125050);
  for (const text of ["1.2.3", "abc", "-5"]) assert.ok(Number.isNaN(parseMoney(text, { blank: 0 })), JSON.stringify(text));
});

// The message the field shows for `text`, or "ok" when the field accepts it.
const check = (field: ReturnType<typeof amountTextSchema>, text: string): string => {
  const parsed = field.safeParse(text);
  return parsed.success ? "ok" : parsed.error.issues.map((i) => i.message).join(" | ");
};

test("amountTextSchema: an amount of at least ₹0.01, else the form's message", () => {
  const field = amountTextSchema({ message: "Enter a valid amount" });
  const cases: [string, string][] = [
    ["1250", "ok"],
    ["₹ 1,50,000.50", "ok"],
    ["0.01", "ok"],
    ["12,5", "ok"],
    ["12.", "ok"],
    [".5", "ok"],
    ["0", "Enter a valid amount"],
    ["0.00", "Enter a valid amount"],
    ["", "Enter a valid amount"],
    ["   ", "Enter a valid amount"],
    ["1.2.3", "Enter a valid amount"],
    ["1,2,3", "Enter a valid amount"],
    ["99.999", "Enter a valid amount"],
    ["-5", "Enter a valid amount"],
    ["abc", "Enter a valid amount"],
  ];
  for (const [text, want] of cases) assert.equal(check(field, text), want, JSON.stringify(text));
});

test("amountTextSchema: `min`, `max` and `blank`", () => {
  const atLeast100 = amountTextSchema({ message: "Too small", min: 10000 });
  assert.equal(check(atLeast100, "100"), "ok");
  assert.equal(check(atLeast100, "99.99"), "Too small");

  // One problem at a time: a typo says so, and never also "Only ₹500 left".
  const upTo500 = amountTextSchema({ message: "Enter a valid amount", max: { paise: 50000, message: "Only ₹500 left" } });
  assert.equal(check(upTo500, "500"), "ok");
  assert.equal(check(upTo500, "500.01"), "Only ₹500 left");
  assert.equal(check(upTo500, "1.2.3"), "Enter a valid amount");
  assert.equal(check(upTo500, "0"), "Enter a valid amount");

  const blankIsZero = amountTextSchema({ message: "Enter a number", min: 0, blank: 0 });
  assert.equal(check(blankIsZero, ""), "ok");
  assert.equal(check(blankIsZero, "0"), "ok");
  assert.equal(check(blankIsZero, "1,50,000"), "ok");
  assert.equal(check(blankIsZero, "1.2.3"), "Enter a number");
});
