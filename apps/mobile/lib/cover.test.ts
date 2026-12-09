import { test } from "node:test";
import assert from "node:assert/strict";
import type { CoverItem } from "@save-n-spend/types";
import { addMonths, canHaveCover, chipDay, chipFor, coverLines, dateProblem, followPurchase, lastDay, leftWords, listLine, RETURN_CHIPS, soonStatus, spanWords, WARRANTY_CHIPS, type DayFmt } from "./cover";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt: DayFmt = {
  weekday: (k) => { const d = new Date(`${k}T00:00:00Z`); return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; },
  dayYear: (k) => { const d = new Date(`${k}T00:00:00Z`); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; },
};

test("quick choices land on the day the mockup shows, short months and leap years included", () => {
  assert.deepEqual(RETURN_CHIPS.map((c) => chipDay("2026-11-30", c)), ["2026-12-07", "2026-12-10", "2026-12-15", "2026-12-30"]);
  assert.deepEqual(WARRANTY_CHIPS.map((c) => chipDay("2026-11-30", c)), ["2027-05-30", "2027-11-30", "2028-11-30", "2029-11-30"]);
  assert.equal(addMonths("2026-08-31", 6), "2027-02-28");
  assert.equal(addMonths("2027-08-31", 6), "2028-02-29");
  assert.equal(addMonths("2028-02-29", 12), "2029-02-28");
  assert.equal(chipDay("2026-12-31", RETURN_CHIPS[0]), "2027-01-07");
  assert.equal(lastDay("2026-11-30", "returnBy"), "2027-11-30");
  assert.equal(lastDay("2026-11-30", "warrantyUntil"), "2036-11-30");
});

test("dates are checked against the purchase as the API checks them", () => {
  assert.equal(dateProblem("2026-11-30", "returnBy", "2026-11-29"), "Return by can't be before the purchase");
  assert.equal(dateProblem("2026-11-30", "returnBy", "2027-12-01"), "Return by can be at most a year after the purchase");
  assert.equal(dateProblem("2026-11-30", "warrantyUntil", "2036-12-01"), "Warranty until can be at most 10 years after the purchase");
  assert.equal(dateProblem("2026-11-30", "warrantyUntil", "2036-11-30"), null);
  assert.equal(dateProblem("2026-11-30", "returnBy", null), null);
  // When moves: a chip-set date moves with it, a picked one stays.
  assert.equal(followPurchase("2026-12-02", RETURN_CHIPS[0], "2026-12-07"), "2026-12-09");
  assert.equal(followPurchase("2026-12-02", null, "2026-12-20"), "2026-12-20");
});

test("time left in words: days, then months, then years and months", () => {
  assert.equal(leftWords("2026-12-03", "2026-12-07"), "4 days left");
  assert.equal(leftWords("2026-12-03", "2026-12-04"), "1 day left");
  assert.equal(leftWords("2026-12-03", "2026-12-03"), "Last day");
  assert.equal(leftWords("2026-12-03", "2027-11-30"), "11 months left");
  assert.equal(leftWords("2026-11-30", "2027-11-30"), "1 year left");
  assert.equal(leftWords("2026-12-03", "2029-10-08"), "2 years 10 months left");
  assert.equal(spanWords("2026-11-30", "2027-11-30"), "1 year");
  assert.equal(spanWords("2026-12-03", "2026-12-20"), "17 days");
});

test("the detail sheet's Cover block: open window, warranty only, returned, nothing", () => {
  const base = { type: "expense" as const };
  const open = coverLines({ ...base, returnBy: "2026-12-07", warrantyUntil: "2027-11-30" }, "2026-12-03", "2026-11-30", fmt, null)!;
  assert.equal(open.returnable, true);
  assert.deepEqual(open.lines.map((l) => [l.title, l.aside, l.tone]), [["Return by Mon, 7 Dec", "4 days left", "warning"], ["Warranty until 30 Nov 2027", "11 months left", "success"]]);
  assert.ok(Math.abs(open.lines[0].progress! - 3 / 7) < 1e-9, "3 of 7 days gone");
  const last = coverLines({ ...base, returnBy: "2026-12-03" }, "2026-12-03", "2026-11-30", fmt, null)!;
  assert.deepEqual([last.lines[0].aside, last.lines[0].tone], ["Last day", "danger"]);
  const closed = coverLines({ ...base, returnBy: "2026-10-18", warrantyUntil: "2029-10-08" }, "2026-12-03", "2026-10-08", fmt, null)!;
  assert.equal(closed.returnable, false);
  assert.deepEqual(closed.lines.map((l) => [l.title, l.aside ?? null]), [["Warranty until 8 Oct 2029", "2 years 10 months left"], ["Return window closed on Sun, 18 Oct", null]]);
  const done = coverLines({ ...base, returnBy: "2026-12-07", warrantyUntil: "2027-11-30", returnedOn: "2026-12-03", refundId: "r" }, "2026-12-03", "2026-11-30", fmt, "Refund ₹ •••• to ICICI Rupay Credit Card")!;
  assert.deepEqual(done.lines.map((l) => [l.title, l.aside]), [["Returned on Thu, 3 Dec", "Refund ₹ •••• to ICICI Rupay Credit Card"]], "the warranty line goes");
  assert.equal(coverLines(base, "2026-12-03", "2026-11-30", fmt, null), null);
  assert.equal(canHaveCover({ type: "income" }), false);
  assert.equal(canHaveCover({ type: "expense", tripId: "t" }), false);
  assert.equal(canHaveCover({ type: "expense", refundOf: "p" }), false);
  assert.equal(canHaveCover(base), true);
});

test("list lines as in the mockup, and More's status", () => {
  const item = (kind: CoverItem["focus"]["kind"], day: string, daysLeft: number, refundId: string | null = null): CoverItem =>
    ({ focus: { kind, day, daysLeft }, transaction: { _id: "t", type: "expense", title: "X", amount: 1, account: "a", category: null, occurredAt: "", refundId } });
  const T = "2026-12-03";
  assert.deepEqual(listLine(item("return", "2026-12-07", 4), T, fmt), { text: "Return by Mon, 7 Dec · 4 days left", tone: "warning" });
  assert.deepEqual(listLine(item("warranty", "2026-12-20", 17), T, fmt), { text: "Warranty until Sun, 20 Dec · 17 days", tone: "warning" });
  assert.deepEqual(listLine(item("warranty", "2027-09-10", 281), T, fmt), { text: "Warranty until 10 Sep 2027", tone: "dim" });
  assert.deepEqual(listLine(item("returned", "2026-11-21", -12, "r"), T, fmt), { text: "Returned on Sat, 21 Nov · refunded", tone: "success" });
  assert.deepEqual(listLine(item("warrantyEnded", "2026-11-01", -32), T, fmt), { text: "Warranty ended on Sun, 1 Nov", tone: "dim" });
  assert.equal(soonStatus(2), "2 soon");
  assert.equal(soonStatus(0), undefined);
});

test("a return or warranty reminder opens its purchase over the list", async () => {
  const { routeFor, LOOK } = await import("./notifications");
  assert.equal(routeFor({ screen: "transaction", id: "6a0025e82e5c0588114cc336" }), "/warranties?txn=6a0025e82e5c0588114cc336");
  assert.equal(routeFor({ screen: "transaction" }), null);
  assert.deepEqual([LOOK.returnWindow.icon, LOOK.warrantyEnding.icon], ["undo", "shield"]);
});

test("a form opened again picks the chip a stored date was set with; any other day is Date…", () => {
  assert.equal(chipFor("2026-12-09", WARRANTY_CHIPS, "2027-12-09")?.label, "1 year");
  assert.equal(chipFor("2026-12-09", RETURN_CHIPS, "2026-12-16")?.label, "7 days");
  assert.equal(chipFor("2026-12-09", RETURN_CHIPS, "2026-12-17"), null);
  assert.equal(chipFor("2026-12-09", RETURN_CHIPS, null), null);
  assert.equal(chipFor("", RETURN_CHIPS, "2026-12-16"), null, "no purchase day yet");
});
