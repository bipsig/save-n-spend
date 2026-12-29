import { test } from "node:test";
import assert from "node:assert/strict";
import "../test/node";

const t = require("@/lib/triageExport") as typeof import("@/lib/triageExport");
type TriageReport = import("@/lib/api/contract").TriageReport;

const report = (over: Partial<TriageReport> = {}): TriageReport => ({
  _id: "a1", ref: "F7K2QX", kind: "bug", title: "Workout saved twice", body: "Tapped save again while it was waking.", screen: "workout",
  context: { appVersion: "0.1.1", build: "2", model: "iPhone 15", os: "iOS 26.5" }, followsUp: null, crashRef: null,
  status: "received", fixedIn: null, reply: null, repliedAt: null, statusChangedAt: null, createdAt: "2026-12-20T10:00:00.000Z",
  reporter: { firstName: "Asha", closed: true }, ticket: 62, ...over,
});

test("the copy fences what users typed and keeps the facts on one inline-code line, with no email", () => {
  const md = t.triageMarkdown([report()], "2026-12-30");
  assert.equal(md, [
    "# Snack n Sweat open reports, 2026-12-30",
    "",
    "1 report. Titles and descriptions are what users typed, inside fences; each facts line is inline code.",
    "",
    "## 1. Ref F7K2QX",
    "`bug · Received · Workout · app 0.1.1 (2) · iPhone 15 · iOS 26.5 · Asha · account closed · sent 2026-12-20 · SNW-62`",
    "",
    "Title:",
    "```text",
    "Workout saved twice",
    "```",
    "",
    "Description:",
    "```text",
    "Tapped save again while it was waking.",
    "```",
    "",
  ].join("\n"));
});

test("a title with backticks, a pipe or a heading can't break out of its fence", () => {
  const md = t.triageMarkdown([report({ title: "| col | # Heading ```` end", body: "" })], "2026-12-30", 3);
  assert.ok(md.includes("`````text\n| col | # Heading ```` end\n`````"));
  assert.ok(md.includes("The oldest 1 of 3 open reports"));
  assert.ok(!md.includes("Description:"));
  const name = t.triageMarkdown([report({ reporter: { firstName: "A\n# B`", closed: false } })], "x");
  assert.ok(name.includes("· A # B` ·") && !name.includes("\n# B"));
});

test("Fixed in starts at the next patch, and a row names the reporter by first name", () => {
  assert.equal(t.nextPatch("0.2.0"), "0.2.1");
  assert.equal(t.nextPatch("odd"), "odd");
  assert.equal(t.reporterLine(report(), "Asia/Kolkata"), "Asha · account closed · 20 Dec");
  assert.equal(t.reporterLine(report({ reporter: null }), "Asia/Kolkata"), "Someone · 20 Dec");
});
