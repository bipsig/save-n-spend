import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, todayIn } from "./days";

test("today is cut in the account's zone", () => {
  const now = new Date("2026-12-27T20:00:00Z"); // 01:30 on 28 Dec in Kolkata, noon on 27 Dec in Los Angeles
  assert.equal(todayIn("Asia/Kolkata", now), "2026-12-28");
  assert.equal(todayIn("America/Los_Angeles", now), "2026-12-27");
});

test("adding days crosses months and years", () => {
  assert.equal(addDays("2026-12-28", -6), "2026-12-22");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
});
