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

test("the CSV holds Activity's three kinds, signed, and no balance correction label (gaps row 68)", () => {
  session.user.prefs.timeZone = "Asia/Kolkata";
  const at = "2026-11-20T06:30:00.000Z";
  const rows = [
    { _id: "1", type: "income", amount: 1_000_00, account: "a", occurredAt: at, title: "Salary" },
    { _id: "2", type: "expense", amount: 250_00, account: "a", occurredAt: at, title: "Lunch" },
    { _id: "3", type: "transfer", amount: 50_00, account: "a", toAccount: "b", occurredAt: at },
  ] as never[];
  const lines = ex.buildCsv(rows).split("\r\n").slice(1).map((l) => l.split(","));
  assert.deepEqual(lines.map((l) => [l[2], l[8]]), [["Income", "1000.00"], ["Expense", "-250.00"], ["Transfer", "-50.00"]]);
  const src = require("fs").readFileSync(require("path").join(__dirname, "export.ts"), "utf8") as string;
  assert.doesNotMatch(src, /Adjustment/);
});

test("a filtered export asks for exactly the rows the filtered list shows (gaps row 72)", () => {
  const bounds = { startDate: "2026-10-01", endDate: "2026-10-31" };
  assert.equal(ex.exportPagePath(2, bounds), "/transactions?page=2&limit=100&startDate=2026-10-01&endDate=2026-10-31&trips=entries");
  assert.equal(
    ex.exportPagePath(1, bounds, { type: "expense", category: ["c1", "c2"], account: ["a1"], search: "rent & co" }),
    "/transactions?page=1&limit=100&startDate=2026-10-01&endDate=2026-10-31&category=c1%2Cc2&account=a1&type=expense&search=rent%20%26%20co&trips=entries",
  );
  const { filterSummary } = require("./transactionQuery") as typeof import("./transactionQuery");
  const names: Record<string, string> = { c1: "Food", c2: "Travel", a1: "HDFC" };
  assert.equal(filterSummary({ type: "expense", category: ["c1", "c2"], account: ["a1"], search: "rent" }, (id) => names[id]), "Expenses · Food, Travel · HDFC · “rent”");
  assert.equal(filterSummary({ account: [] }, (id) => names[id]), null, "nothing narrows the list");
});
