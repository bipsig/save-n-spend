import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/pdfShell.test.ts

const session = { user: { prefs: { timeZone: "Asia/Kolkata" } } };
fake("@/store/session", { useSession: { getState: () => session } });

const shell = require("./pdfShell") as typeof import("./pdfShell");

test("every PDF prints dates, signs and amount colours one way (gaps row 163)", () => {
  // 21 Nov, 00:30 in India is still the 20th in UTC: the account's day.
  assert.equal(shell.pdfDate("2026-11-20T19:00:00Z"), "21 Nov 2026");
  assert.equal(shell.pdfDay("2026-11-21"), "21 Nov 2026");
  assert.deepEqual([1, 0, -1].map(shell.amountTone), ["pos", "", "neg"]);
  const html = shell.pdfDocument({ section: "Transactions", rangeLabel: "November 2026", meta: "", body: "" });
  for (const rule of [".amt.pos", ".amt.neg", ".amt.out", ".legend", ".dot"]) assert.ok(html.includes(rule), rule);
  assert.equal(shell.PDF_CHART.width, 540);
});

const contrastOnWhite = (hex: string): number => {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};

test("every PDF prints its colours as written, and its lightest text reads on white (gaps row 278)", () => {
  const html = shell.pdfDocument({ section: "Transactions", rangeLabel: "November 2026", meta: "", body: "" });
  assert.match(html, /html \{ -webkit-print-color-adjust: exact; print-color-adjust: exact; \}/);
  for (const key of ["ink", "muted", "faint"] as const) {
    assert.ok(contrastOnWhite(shell.PDF_COLORS[key]) >= 4.5, `${key} ${contrastOnWhite(shell.PDF_COLORS[key]).toFixed(2)}`);
  }
});
