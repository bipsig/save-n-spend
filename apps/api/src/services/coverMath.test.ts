import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addYears, coverOrder, coverProblems, coverReminders, coverState, daysBetween } from "./coverMath";

describe("coverMath", () => {
    it("counts calendar days and steps years, 29 Feb to 28 Feb", () => {
        assert.equal(daysBetween("2026-11-30", "2026-12-07"), 7);
        assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
        assert.equal(daysBetween("2028-02-28", "2028-03-01"), 2);
        assert.equal(addYears("2028-02-29", 1), "2029-02-28");
        assert.equal(addYears("2026-11-30", 10), "2036-11-30");
    });

    it("limits Return by to a year and Warranty until to ten, never before the purchase", () => {
        assert.deepEqual(coverProblems("2026-11-30", { returnBy: "2026-11-30", warrantyUntil: "2036-11-30" }), []);
        assert.deepEqual(coverProblems("2026-11-30", { returnBy: "2027-11-30", warrantyUntil: null }), []);
        assert.deepEqual(coverProblems("2026-11-30", { returnBy: "2026-11-29" }), [["returnBy", "Return by can't be before the purchase"]]);
        assert.deepEqual(coverProblems("2026-11-30", { returnBy: "2027-12-01" }), [["returnBy", "Return by can be at most a year after the purchase"]]);
        assert.deepEqual(coverProblems("2026-11-30", { warrantyUntil: "2036-12-01" }), [["warrantyUntil", "Warranty until can be at most 10 years after the purchase"]]);
        assert.deepEqual(coverProblems("2026-11-30", { warrantyUntil: "2026-11-01" }), [["warrantyUntil", "Warranty until can't be before the purchase"]]);
    });

    it("groups: lapsing soon within 7 days of a return or 30 of a warranty, covered, expired", () => {
        const T = "2026-12-03";
        assert.deepEqual(coverState({ returnBy: "2026-12-07", warrantyUntil: "2027-11-30" }, T), { group: "soon", focus: { kind: "return", day: "2026-12-07", daysLeft: 4 } });
        assert.deepEqual(coverState({ warrantyUntil: "2026-12-20" }, T), { group: "soon", focus: { kind: "warranty", day: "2026-12-20", daysLeft: 17 } });
        assert.deepEqual(coverState({ returnBy: "2026-12-11", warrantyUntil: "2027-09-10" }, T)?.group, "covered");
        assert.deepEqual(coverState({ returnBy: "2026-10-18", warrantyUntil: "2029-10-08" }, T), { group: "covered", focus: { kind: "warranty", day: "2029-10-08", daysLeft: 1040 } });
        // On the last day the window is still open, and soon.
        assert.equal(coverState({ returnBy: T }, T)?.focus.kind, "return");
        assert.deepEqual(coverState({ warrantyUntil: "2026-11-01" }, T), { group: "expired", focus: { kind: "warrantyEnded", day: "2026-11-01", daysLeft: -32 } });
        assert.deepEqual(coverState({ returnBy: "2026-11-20" }, T)?.focus.kind, "returnClosed");
        assert.deepEqual(coverState({ returnBy: "2026-12-07", warrantyUntil: "2027-01-01", returnedOn: "2026-11-21" }, T), { group: "expired", focus: { kind: "returned", day: "2026-11-21", daysLeft: -12 } });
        assert.equal(coverState({}, T), null);
    });

    it("an expired item leaves the list a year after it ends", () => {
        assert.equal(coverState({ warrantyUntil: "2025-12-03" }, "2026-12-03")?.group, "expired");
        assert.equal(coverState({ warrantyUntil: "2025-12-02" }, "2026-12-03"), null);
        assert.equal(coverState({ returnedOn: "2025-12-02" }, "2026-12-03"), null);
        assert.equal(coverState({ returnBy: "2025-12-01", warrantyUntil: "2026-01-10" }, "2026-12-03")?.focus.day, "2026-01-10");
    });

    it("orders soon and covered by the nearest date, expired newest first", () => {
        const T = "2026-12-03";
        const rows = [{ warrantyUntil: "2029-10-08" }, { warrantyUntil: "2027-09-10" }, { warrantyUntil: "2026-11-01" }, { returnedOn: "2026-11-21" }]
            .map((r) => coverState(r, T)!).sort(coverOrder);
        assert.deepEqual(rows.filter((r) => r.group === "covered").map((r) => r.focus.day), ["2027-09-10", "2029-10-08"]);
        assert.deepEqual(rows.filter((r) => r.group === "expired").map((r) => r.focus.day), ["2026-11-21", "2026-11-01"]);
    });

    it("reminders: two days before and on the last day of a return, 30 days before a warranty ends", () => {
        const row = { returnBy: "2026-12-07", warrantyUntil: "2027-01-04" };
        assert.deepEqual(coverReminders("t1", row, "2026-12-04"), []);
        assert.deepEqual(coverReminders("t1", row, "2026-12-05"), [
            { occasion: "return2d", day: "2026-12-07", daysLeft: 2, dedupeKey: "cover:t1:return:2026-12-07:2d" },
            { occasion: "warranty30d", day: "2027-01-04", daysLeft: 30, dedupeKey: "cover:t1:warranty:2027-01-04:30d" },
        ]);
        // A day the job missed is caught up the next day, under the same key.
        assert.equal(coverReminders("t1", row, "2026-12-06")[0].dedupeKey, "cover:t1:return:2026-12-07:2d");
        assert.deepEqual(coverReminders("t1", row, "2026-12-07")[0], { occasion: "returnLast", day: "2026-12-07", daysLeft: 0, dedupeKey: "cover:t1:return:2026-12-07:last" });
        assert.deepEqual(coverReminders("t1", row, "2026-12-08").map((r) => r.occasion), ["warranty30d"]);
        assert.deepEqual(coverReminders("t1", row, "2027-01-04"), []);
        assert.deepEqual(coverReminders("t1", { ...row, returnedOn: "2026-12-05" }, "2026-12-05"), []);
        // Across a year end.
        assert.deepEqual(coverReminders("t2", { returnBy: "2027-01-01" }, "2026-12-30").map((r) => r.daysLeft), [2]);
    });
});
