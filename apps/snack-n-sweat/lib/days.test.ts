import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, firstDayOf, isDayKey, todayIn } from "./days";

test("today is cut in the account's zone", () => {
  const now = new Date("2026-12-27T20:00:00Z"); // 01:30 on 28 Dec in Kolkata, noon on 27 Dec in Los Angeles
  assert.equal(todayIn("Asia/Kolkata", now), "2026-12-28");
  assert.equal(todayIn("America/Los_Angeles", now), "2026-12-27");
});

test("history starts at the server's first day, else the day the account was made in its zone", () => {
  assert.equal(firstDayOf({ since: "2026-12-20T20:00:00Z", firstDay: "2026-11-03" }, "Asia/Kolkata"), "2026-11-03");
  assert.equal(firstDayOf({ since: "2026-12-20T20:00:00Z" }, "Asia/Kolkata"), "2026-12-21");
  assert.equal(firstDayOf({ since: "2026-12-20T20:00:00Z" }, "America/Los_Angeles"), "2026-12-20");
});

test("adding days crosses months and years", () => {
  assert.equal(addDays("2026-12-28", -6), "2026-12-22");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
});

test("a day key is a real day", () => {
  assert.equal(isDayKey("2026-12-23"), true);
  assert.equal(isDayKey("2028-02-29"), true);
  for (const bad of ["2026-02-30", "2026-13-01", "23-12-2026", "", "2026-12-23x"]) assert.equal(isDayKey(bad), false, bad);
});
