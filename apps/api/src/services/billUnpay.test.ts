import { test } from "node:test";
import assert from "node:assert/strict";
import { unpaidFields } from "./billUnpay";

const at = (iso: string) => new Date(iso);
const monthly = { recurring: true, status: "pending" as const, frequency: "monthly" as const, anchorDay: 31 };

test("unpaidFields: the latest occurrence goes back, on the anchor; an edited or skipped-past bill keeps its day (gaps row 336)", () => {
    // Paid for 31 Jan, now due 28 Feb (clamped): back to 31 Jan, 31 Dec settled by the payment left.
    const left = [{ occurredAt: at("2025-12-31T06:30:00Z"), billDueDay: "2025-12-31" }];
    assert.deepEqual(unpaidFields({ ...monthly, dueDay: "2026-02-28", settledDue: "2026-01-31" }, "2026-01-31", left),
        { dueDay: "2026-01-31", settledDue: "2025-12-31", lastPaidAt: at("2025-12-31T06:30:00Z") });
    // 31 Dec was skipped, not paid: nothing records it, so nothing reads settled.
    assert.deepEqual(unpaidFields({ ...monthly, dueDay: "2026-02-28", settledDue: "2026-01-31" }, "2026-01-31", []),
        { dueDay: "2026-01-31", settledDue: null, lastPaidAt: null });
    // The due day was edited after paying, or a later occurrence skipped: only lastPaidAt moves.
    assert.deepEqual(unpaidFields({ ...monthly, dueDay: "2026-02-10", settledDue: "2026-01-31" }, "2026-01-31", []), { lastPaidAt: null });
    assert.deepEqual(unpaidFields({ ...monthly, dueDay: "2026-03-31", settledDue: "2026-02-28" }, "2026-01-31", left), { lastPaidAt: at("2025-12-31T06:30:00Z") });
    // A day an older API wrote: withBillDays drops settledDue, so nothing says this payment settled it.
    assert.deepEqual(unpaidFields({ ...monthly, dueDay: "2026-02-28", settledDue: undefined }, "2026-01-31", []), { lastPaidAt: null });
    // Yearly steps a year.
    assert.deepEqual(unpaidFields({ ...monthly, frequency: "yearly", anchorDay: 1, dueDay: "2027-04-01", settledDue: "2026-04-01" }, "2026-04-01", []),
        { dueDay: "2026-04-01", settledDue: null, lastPaidAt: null });
});

test("unpaidFields: a one-off is pending again only when no payment of it is left (gaps row 336)", () => {
    const oneOff = { recurring: false, status: "paid" as const, dueDay: "2026-03-10", anchorDay: 10 };
    assert.deepEqual(unpaidFields(oneOff, "2026-03-10", []), { status: "pending", lastPaidAt: null });
    const left = [{ occurredAt: at("2026-03-11T06:30:00Z"), billDueDay: "2026-03-10" }];
    assert.deepEqual(unpaidFields(oneOff, "2026-03-10", left), { lastPaidAt: at("2026-03-11T06:30:00Z") });
});
