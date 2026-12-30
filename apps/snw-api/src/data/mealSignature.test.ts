import { it } from "node:test";
import assert from "node:assert/strict";
import { mealSignature } from "./mealSignature";

// The app's cases (lib/food/recent.test.ts), so both sides agree on "the same meal".
const item = (name: string, qty = 1, unit = "plate") => ({ name, qty, unit });

it("the same items in another order are the same meal; another quantity or dish isn't", () => {
    const a = mealSignature([item("Poha"), item("chai", 1, "cup")]);
    assert.equal(mealSignature([item("chai", 1, "cup"), item("poha")]), a, "order and case don't count");
    assert.equal(mealSignature([item("poha", 1, "plate"), item("Chai!", 1, "cup")]), a, "punctuation doesn't count");
    assert.notEqual(mealSignature([item("poha", 2), item("chai", 1, "cup")]), a);
    assert.notEqual(mealSignature([item("poha"), item("chai", 1, "glass")]), a);
    assert.notEqual(mealSignature([item("poha")]), a);
});
