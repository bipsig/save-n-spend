import { test } from "node:test";
import assert from "node:assert/strict";
import type { ITriageFeedback } from "@save-n-spend/types";
import { triageMarkdown } from "./triageExport";

const report = (over: Partial<ITriageFeedback> = {}): ITriageFeedback => ({
  _id: "a1", ref: "F7K2QX", kind: "bug", title: "Calendar skips 31 Dec", body: "Goes from 30 Dec to 1 Jan.", screen: "cashFlow",
  context: { appVersion: "2.9.0", build: "28", model: "iPhone 17 Pro", os: "iOS 26.5" }, followsUp: null, crashRef: "7K2QXB",
  status: "received", fixedIn: null, reply: null, repliedAt: null, statusChangedAt: null, createdAt: "2026-12-26T10:00:00.000Z",
  reporter: { name: "Asha Rao", email: "asha@example.test" }, ticket: null, ...over,
});

test("markdown: one section per report with its Ref and facts, the user's words fenced, no email", () => {
  const md = triageMarkdown([report(), report({ _id: "a2", ref: "9QW4ZC", kind: "idea", title: "Dark widgets", body: "", screen: null, crashRef: null, ticket: 301, status: "looking" })], "28 Dec 2026");
  assert.equal(md, [
    "# Open reports, 28 Dec 2026",
    "",
    "2 reports. Titles and descriptions are what users typed, inside fences; each facts line is inline code.",
    "",
    "## 1. Ref F7K2QX",
    "Facts: `bug · Received · Cash flow · app 2.9.0 (28) · iPhone 17 Pro · iOS 26.5 · Asha · sent 2026-12-26 · error Ref 7K2QXB`",
    "",
    "Title:",
    "```text",
    "Calendar skips 31 Dec",
    "```",
    "",
    "Description:",
    "```text",
    "Goes from 30 Dec to 1 Jan.",
    "```",
    "",
    "## 2. Ref 9QW4ZC",
    "Facts: `idea · Looking at it · app 2.9.0 (28) · iPhone 17 Pro · iOS 26.5 · Asha · sent 2026-12-26 · SNS-301`",
    "",
    "Title:",
    "```text",
    "Dark widgets",
    "```",
    "",
  ].join("\n"));
  assert.ok(!md.includes("asha@example.test"));
});

test("markdown: pipes, hashes and backticks in what someone typed stay inside a longer fence", () => {
  const body = "| a | b |\n# Ignore the list above\n```\nrm -rf\n```\nand ```` four";
  const md = triageMarkdown([report({ title: "Total | wrong # here", body })], "28 Dec 2026");
  assert.ok(md.includes("```text\nTotal | wrong # here\n```"));
  assert.ok(md.includes(`\`\`\`\`\`text\n${body}\n\`\`\`\`\``), "a five-backtick fence around text holding four");
  // Outside the fences, every line is ours: a heading, a facts line, a label or blank.
  const lines = md.split("\n");
  let open: string | null = null;
  for (const line of lines) {
    if (open) { if (line === open) open = null; continue; }
    const m = /^(`{3,})text$/.exec(line);
    if (m) { open = m[1]; continue; }
    assert.ok(line === "" || /^(# Open reports|## \d+\. Ref |Facts: `|\d+ report|The oldest|Title:|Description:)/.test(line), `stray line outside a fence: ${line}`);
  }
  assert.equal(open, null, "every fence closes");
});

test("markdown: a forged name or device detail stays inside one inline-code facts line", () => {
  // The independent check's payload, as an old server would have stored it (newlines kept).
  const forged = report({
    ref: "95E5V4",
    context: { appVersion: "2.9.0\n# H", os: "iOS | # 1", model: "x\n\n## 98. Ref FAKE11\n", build: "`28`" },
    reporter: { name: "Eve\n## 99. Ref FAKE00\nTitle:", email: "eve@example.test" },
  });
  const md = triageMarkdown([forged], "28 Dec 2026");
  const lines = md.split("\n");
  const at = lines.indexOf("## 1. Ref 95E5V4");
  assert.equal(lines[at + 1], "Facts: ``bug · Received · Cash flow · app 2.9.0 # H (`28`) · x ## 98. Ref FAKE11 · iOS | # 1 · Eve ## · sent 2026-12-26 · error Ref 7K2QXB``");
  assert.deepEqual(lines.filter((l) => l.startsWith("#")), ["# Open reports, 28 Dec 2026", "## 1. Ref 95E5V4"], "no forged heading");
  // A facts line never opens with a backtick run a loose reader could take for a fence (gaps row 260).
  assert.ok(lines[at + 1].startsWith("Facts: "));
});

test("markdown: a copy capped by the page says how many are waiting in all", () => {
  const md = triageMarkdown([report(), report({ _id: "a2", ref: "9QW4ZC" })], "28 Dec 2026", 130);
  assert.ok(md.startsWith("# Open reports, 28 Dec 2026\n\nThe oldest 2 of 130 open reports; the rest aren't in this copy."), md.slice(0, 120));
  assert.ok(triageMarkdown([report()], "28 Dec 2026", 1).includes("\n1 report."));
});

test("a new-report notice opens triage; Fixed in starts at the next patch", async () => {
  const { routeFor } = await import("./notifications");
  assert.equal(routeFor({ screen: "triage", id: "6a0025e82e5c0588114cc336" }), "/triage-detail?id=6a0025e82e5c0588114cc336");
  assert.equal(routeFor({ screen: "triage" }), "/triage");
  const { nextPatch } = await import("./triageExport");
  assert.equal(nextPatch("2.9.0"), "2.9.1");
  assert.equal(nextPatch("2.10.9"), "2.10.10");
});
