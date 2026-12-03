import { test } from "node:test";
import assert from "node:assert/strict";
import { rateDays, spendDayKeys } from "./figures";
import { netTransferred } from "./investmentMath";

const IST = "Asia/Kolkata";

test("a spend day is a day with spending; income or a transfer alone doesn't make one (gaps row 111)", () => {
    const days = [
        { _id: "2026-10-01", total: 0, everyday: 0 },
        { _id: "2026-10-02", total: 500, everyday: 500 },
        { _id: "2026-10-03", total: 1_500, everyday: 0 },
    ];
    assert.deepEqual([...spendDayKeys(days)], ["2026-10-02", "2026-10-03"]);
    assert.deepEqual([...spendDayKeys(days, (d) => d.everyday)], ["2026-10-02"], "a trip-only day isn't an everyday spend day");
});

test("a rate divides a running window by the days so far, today included, and a closed one by its length (gaps row 112)", () => {
    const start = new Date("2026-10-31T18:30:00Z"); // 1 Nov in Kolkata
    const end = new Date("2026-11-30T18:30:00Z");
    assert.equal(rateDays({ start, end }, IST, new Date("2026-11-14T06:30:00Z")), 14);
    assert.equal(rateDays({ start, end }, IST, new Date("2026-12-02T06:30:00Z")), 30);
    // 30 Nov at 23:44 in Kolkata: still November, day 30.
    assert.equal(rateDays({ start, end }, IST, new Date("2026-11-30T18:14:00Z")), 30);
    // 25 Oct in London is 25 hours long (the clocks go back) and still one day.
    assert.equal(rateDays({ start: new Date("2026-10-24T23:00:00Z"), end: new Date("2026-10-26T00:00:00Z") }, "Europe/London", new Date("2026-11-01T00:00:00Z")), 1);
});

test("invested counts transfers in less transfers out, the same for the hub and the basis edit (gaps row 116)", () => {
    const transfers = [
        { amount: 1_000, account: "bank", toAccount: "fund" },
        { amount: 300, account: "fund", toAccount: "bank" },
        { amount: 200, account: "gold", toAccount: "fund" },
        { amount: 50, account: "bank", toAccount: "gold" },
    ];
    assert.equal(netTransferred("fund", transfers), 900);
    assert.equal(netTransferred("gold", transfers), -150);
    assert.equal(netTransferred("none", transfers), 0);
});
