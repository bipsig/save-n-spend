import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/maskAmounts.test.ts

fake("@/store/settings", { useSettings: { getState: () => ({ privacyMode: false, peeking: false }) } });

const { AMOUNT_HIDDEN, maskAmounts, maskedSentenceLabel, spoken, splitAmounts } = require("./maskAmounts") as typeof import("./maskAmounts");

test("labels built from masked figures say a hidden amount, sign kept as a word (gaps row 181)", () => {
  assert.equal(spoken(`HDFC Savings, ${M} available`), "HDFC Savings, a hidden amount available");
  assert.equal(spoken(`Gain, +${M}`), "Gain, plus hidden amount");
  assert.equal(spoken(`Spent −${M} of ${M}`), "Spent minus a hidden amount of a hidden amount");
  assert.equal(spoken(`Owes you ${M.replace(" ", "\u00A0")}`), "Owes you a hidden amount");
  assert.equal(spoken("₹4,200.00 spent"), "₹4,200.00 spent", "an unmasked figure is left alone");
  assert.equal(spoken("Password ••••••••"), "Password ••••••••", "bullets with no rupee are not a figure");
});
const { MASKED_MONEY: M } = require("./money") as typeof import("./money");

test("whole-rupee server sentences (before 2.8.4)", () => {
  assert.equal(maskAmounts("₹4,200 of ₹5,000 spent"), `${M} of ${M} spent`);
  assert.equal(maskAmounts("In ₹0 · out ₹6,350"), `In ${M} · out ${M}`);
  assert.equal(maskAmounts("₹999 due today"), `${M} due today`);
  assert.equal(maskAmounts("₹33,910 saved this period"), `${M} saved this period`);
  assert.equal(
    maskAmounts("₹4,200 of ₹5,000 spent with 15 days left — about ₹280 a day in it."),
    `${M} of ${M} spent with 15 days left — about ${M} a day in it.`,
  );
});

test("exact-paise, one-decimal server sentences (2.8.4)", () => {
  assert.equal(maskAmounts("₹33,909.80 saved this period"), `${M} saved this period`);
  assert.equal(maskAmounts("Down 6.0% from last time."), "Down 6.0% from last time.");
  assert.equal(
    maskAmounts("Keeping 15.0% of what comes in. The usual target is 20.0% — about ₹24,000.00 a month at your income."),
    `Keeping 15.0% of what comes in. The usual target is 20.0% — about ${M} a month at your income.`,
  );
  assert.equal(maskAmounts("₹4,200.50 of ₹5,000.00 spent"), `${M} of ${M} spent`);
});

test("the server's own sentences, as utils/money.ts formats them", () => {
  assert.equal(maskAmounts("₹1,38,888.89 saved this period"), `${M} saved this period`);
  assert.equal(maskAmounts("−₹1,38,888.89 saved this period"), `${M} saved this period`);
  assert.equal(maskAmounts("The bill is ₹35,717.00; HDFC has ₹0.00."), `The bill is ${M}; HDFC has ${M}.`);
  assert.equal(
    maskAmounts("₹13,88,888.89 on hand covers 4.5 months. Three months of your own expenses — about ₹2,40,000.50 — is the usual floor."),
    `${M} on hand covers 4.5 months. Three months of your own expenses — about ${M} — is the usual floor.`,
  );
  assert.equal(maskAmounts("Biggest expense of the period: Flat 2B, ₹35,717.00"), `Biggest expense of the period: Flat 2B, ${M}`);
  assert.equal(maskAmounts("Your heaviest week this period — ₹12,34,567.10 spent"), `Your heaviest week this period — ${M} spent`);
  assert.equal(
    maskAmounts("Spent ₹79,640.20 plus ₹6,450.00 on trips, earned ₹1,20,000.00 — ₹33,909.80 put aside. 12 transactions."),
    `Spent ${M} plus ${M} on trips, earned ${M} — ${M} put aside. 12 transactions.`,
  );
  assert.equal(maskAmounts("Index fund · invest in 2 days"), "Index fund · invest in 2 days");
});

test("Indian grouping, lakhs and crores", () => {
  assert.equal(maskAmounts("₹1,00,000.00 saved"), `${M} saved`);
  assert.equal(maskAmounts("₹12,34,56,789 net worth"), `${M} net worth`);
  assert.equal(maskAmounts("about ₹2.4L"), `about ${M}`);
  assert.equal(maskAmounts("₹1.2 lakh on hand, ₹3 crores later, ₹5Cr, ₹12k"), `${M} on hand, ${M} later, ${M}, ${M}`);
});

test("signs go with the figure", () => {
  assert.equal(maskAmounts("+₹17,600.00 this period"), `${M} this period`);
  assert.equal(maskAmounts("Net −₹450.25 today"), `Net ${M} today`);
  assert.equal(maskAmounts("Net -₹450 today"), `Net ${M} today`);
  assert.equal(maskAmounts("(−₹450)"), `(${M})`);
  // A hyphen joined to a word is a hyphen, not a minus.
  assert.equal(maskAmounts("pre-₹500 era"), `pre-${M} era`);
});

test("ranges", () => {
  assert.equal(maskAmounts("₹4,200 of ₹5,000"), `${M} of ${M}`);
  assert.equal(maskAmounts("₹4,200–₹5,000 a month"), `${M}–${M} a month`);
  assert.equal(maskAmounts("₹4,200–5,000 a month"), `${M} a month`);
  assert.equal(maskAmounts("₹4,200-5,000.50 a month"), `${M} a month`);
});

test("punctuation next to a figure stays", () => {
  assert.equal(maskAmounts("Rent, ₹28,000."), `Rent, ${M}.`);
  assert.equal(maskAmounts("₹28,000, then ₹1,000"), `${M}, then ${M}`);
  assert.equal(maskAmounts("₹500: done"), `${M}: done`);
  assert.equal(maskAmounts("₹ 500 with a space"), `${M} with a space`);
  assert.equal(maskAmounts("₹\u00A0500 with a no-break space"), `${M} with a no-break space`);
});

test("words, percentages and other numbers stay", () => {
  for (const s of ["Up 4% from last time.", "3 bills due in 2 days", "Your daily summary is ready.", "", "₹", "₹ •••• already", "Rs 500 isn't ours"]) {
    assert.equal(maskAmounts(s), s);
  }
  // Masking twice changes nothing.
  const once = maskAmounts("₹4,200 of ₹5,000 spent");
  assert.equal(maskAmounts(once), once);
});

test("maskAmounts puts the given words in each figure's place", () => {
  assert.equal(maskAmounts("₹4,200 of ₹5,000 spent", AMOUNT_HIDDEN), "hidden amount of hidden amount spent");
});

test("splitting gives the sentence back unchanged", () => {
  for (const s of ["₹4,200 of ₹5,000 spent", "Biggest expense of the period: Rent, ₹28,000.00", "+₹1 and −₹2", "no figures"]) {
    assert.equal(splitAmounts(s).map((p) => p.text).join(""), s);
  }
  assert.deepEqual(splitAmounts("Rent, ₹28,000."), [
    { text: "Rent, ", amount: false },
    { text: "₹28,000", amount: true },
    { text: ".", amount: false },
  ]);
  assert.deepEqual(splitAmounts("₹1"), [{ text: "₹1", amount: true }]);
});

test("SNS-201: a masked server sentence says a hidden amount, with no doubled article", () => {
  assert.equal(maskedSentenceLabel("You spent ₹4,200 against a ₹5,000 limit."), "You spent a hidden amount against a hidden amount limit.");
  assert.equal(maskedSentenceLabel("Net worth is up +₹12,000, an ₹8L gain."), "Net worth is up plus a hidden amount, a hidden amount gain.");
  assert.equal(maskedSentenceLabel("Saved 12% this month."), "Saved 12% this month.");
});

test("SNS-201: a label the app builds says a hidden amount after a or an, not a amount hidden", () => {
  // On main this read "Spent amount hidden against a amount hidden limit".
  assert.equal(spoken(`Spent ${M} against a ${M} limit`), "Spent a hidden amount against a hidden amount limit");
  assert.equal(spoken(`An ${M} gain`), "A hidden amount gain");
  assert.equal(spoken(`Down a −${M} change`), "Down minus a hidden amount change");
  assert.equal(spoken(`Data ${M} left`), "Data a hidden amount left", "a word ending in a is not an article");
});

test("SNS-201 ruling: one phrase in both helpers, bare values without the article, capitalised at a sentence start", () => {
  // The two Home cards the check heard side by side, one through each helper.
  assert.equal(
    spoken(`No-spend days: 26 of 31 so far this month. ${M} a day this month, down from ${M} a day last month.`),
    "No-spend days: 26 of 31 so far this month. A hidden amount a day this month, down from a hidden amount a day last month.",
  );
  assert.equal(
    maskedSentenceLabel("On pace to finish ₹1,200 over. ₹4,000 of ₹5,000 spent."),
    "On pace to finish a hidden amount over. A hidden amount of a hidden amount spent.",
  );
  // Tiles: a bare value.
  assert.equal(spoken(`Income: ${M}, 0.0% vs Nov. Opens Activity.`), "Income: hidden amount, 0.0% vs Nov. Opens Activity.");
  assert.equal(spoken(`Net worth: ${M}, +${M}.`), "Net worth: hidden amount, plus hidden amount.");
  assert.equal(spoken(M), "Hidden amount");
  // The same sentence reads the same through either helper.
  assert.equal(spoken(`You spent ${M} against a ${M} limit.`), maskedSentenceLabel("You spent ₹4,200 against a ₹5,000 limit."));
});
