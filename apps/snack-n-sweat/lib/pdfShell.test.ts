import { test } from "node:test";
import assert from "node:assert/strict";

const { PDF_COLORS, pdfDocument } = require("./pdfShell") as typeof import("./pdfShell");

const contrastOnWhite = (hex: string): number => {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};

// On the phone, WebKit's print lightened the faint estimate lines from #a0928a to #f4dfd3, near
// white (measured on a simulator PDF, 30 Dec 2026). The document keeps its colours, and the
// lightest text grey still reads on paper.
test("the PDF prints its colours as written, and its lightest text reads on white", () => {
  const html = pdfDocument({ rangeLabel: "x", body: "", footer: [] });
  assert.match(html, /html \{ -webkit-print-color-adjust: exact; print-color-adjust: exact; \}/);
  for (const key of ["ink", "muted", "faint"] as const) assert.ok(contrastOnWhite(PDF_COLORS[key]) >= 4.5, `${key} ${contrastOnWhite(PDF_COLORS[key]).toFixed(2)}`);
});
