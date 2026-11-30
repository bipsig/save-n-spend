import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("@/store/session", { useSession: { getState: () => ({ user: null }) } });
const { addMonthsClamped, goalPace } = require("./goalPace") as typeof import("./goalPace");
const { dayKey, instantInZone } = require("./zone") as typeof import("./zone");

const NOW = new Date("2026-11-22T06:30:00Z");
const IST = "Asia/Kolkata";

test("goal pace on the card counts average months, as the API's goalPace does", () => {
  // ₹30,000 of ₹1,00,000 in 365 days (11.99 months) → ₹2,501.71 a month → 28 more months.
  const p = goalPace({ target: 10_000_000, saved: 3_000_000, createdAt: "2025-11-22T06:30:00Z" }, NOW, IST);
  assert.equal(p.monthsNeeded, 28);
  assert.equal(p.projectedDate, "2029-03-22T06:30:00.000Z");
});

test("a month on from the 29th-31st is the next month, clamped, in every zone (gaps row 232)", () => {
  for (const zone of ["Asia/Kolkata", "Europe/London", "America/Los_Angeles", "Pacific/Auckland", "Pacific/Kiritimati"]) {
    const on = (y: number, m: number, d: number, months: number) => dayKey(addMonthsClamped(instantInZone(zone, y, m, d, 23, 30), zone, months), zone);
    assert.equal(on(2027, 1, 30, 1), "2027-02-28", zone);
    assert.equal(on(2026, 10, 31, 1), "2026-11-30", zone);
    assert.equal(on(2026, 12, 31, 2), "2027-02-28", zone);
    assert.equal(on(2027, 12, 31, 2), "2028-02-29", zone);
  }
  // Worked out on 30 Jan: one more month is February.
  const p = goalPace({ target: 200_000, saved: 100_000, createdAt: "2027-01-10T06:30:00Z" }, new Date("2027-01-30T06:30:00Z"), IST);
  assert.deepEqual(p, { monthsNeeded: 1, projectedDate: "2027-02-28T06:30:00.000Z" });
});

test("goal pace: achieved is 0 months, nothing saved has no projection, a young goal counts a whole month", () => {
  assert.deepEqual(goalPace({ target: 100, saved: 100, createdAt: "2026-01-01T00:00:00Z" }, NOW, IST), { monthsNeeded: 0, projectedDate: null });
  assert.deepEqual(goalPace({ target: 100, saved: 0, createdAt: "2026-01-01T00:00:00Z" }, NOW, IST), { monthsNeeded: null, projectedDate: null });
  assert.equal(goalPace({ target: 1_000, saved: 100, createdAt: "2026-11-20T00:00:00Z" }, NOW, IST).monthsNeeded, 9);
});
