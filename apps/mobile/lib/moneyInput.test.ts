import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMoney } from "./format/moneyInput";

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

test("a blank field is NaN, as before", () => {
  for (const text of ["", "   ", "₹", "₹ "]) assert.ok(Number.isNaN(parseMoney(text)), JSON.stringify(text));
});
