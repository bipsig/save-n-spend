import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/export.test.ts
//
// What the transactions export prints for dates, with the account in a zone west of UTC.

const session = { user: { prefs: { timeZone: "America/Los_Angeles" } } };
fake("@/store/session", { useSession: { getState: () => session } });
fake("@/lib/api", { get: async () => ({}) });
fake("@/lib/categories", { categoryLabel: () => ({ path: "" }) });
fake("@/lib/accounts", { accountById: () => undefined });
fake("expo-file-system/legacy", {});
fake("expo-sharing", {});
fake("expo-print", {});
fake("@/lib/money", { formatMoneyExact: (p: number) => `₹${(p / 100).toFixed(2)}` });
const ex = require("./export") as typeof import("./export");

test("a trip's span is its own days in every zone (gaps row 234)", () => {
  const trip = { startDate: "2026-10-01T00:00:00.000Z", endDate: "2026-10-05T00:00:00.000Z" };
  for (const zone of ["America/Los_Angeles", "Asia/Kolkata", "Pacific/Kiritimati"]) {
    session.user.prefs.timeZone = zone;
    assert.equal(ex.tripNote(trip), "Trip 1–5 Oct 2026 · your share", zone);
  }
  assert.equal(ex.tripNote({ startDate: undefined, endDate: undefined }), "your share");
});

test("the PDF prints the app's clock in the account zone (gaps row 237)", () => {
  session.user.prefs.timeZone = "America/Los_Angeles";
  assert.equal(ex.pdfClock(new Date("2026-11-20T22:05:00Z")), "2:05 pm");
  session.user.prefs.timeZone = "Asia/Kolkata";
  assert.equal(ex.pdfClock(new Date("2026-11-20T18:35:00Z")), "12:05 am");
});
