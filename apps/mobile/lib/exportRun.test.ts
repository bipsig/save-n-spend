import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { join } from "path";
import { settleExport } from "./exportRun";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/exportRun.test.ts

const failure = (err: unknown) => `Failed: ${(err as Error).message}`;

test("every export run ends one of three ways (gaps row 70)", async () => {
  assert.deepEqual(await settleExport(async () => ({ shared: true, count: 3, done: "3 transactions exported as CSV", empty: "x" }), failure), { kind: "done", toast: "3 transactions exported as CSV" });
  assert.deepEqual(await settleExport(async () => ({ shared: false, count: 0, done: "x", empty: "Nothing in October." }), failure), { kind: "empty", text: "Nothing in October." });
  assert.deepEqual(await settleExport(async () => { throw new Error("no signal"); }, failure), { kind: "failed", text: "Failed: no signal" });
});

test("Activity, Insights and Investments export through the one sheet", () => {
  const read = (f: string) => readFileSync(join(__dirname, "../components/sheets", f), "utf8");
  for (const f of ["ExportSheet.tsx", "InvestmentsExportSheet.tsx"]) {
    const src = read(f);
    assert.match(src, /<ReportExportSheet/, f);
    assert.doesNotMatch(src, /<AppSheet|toast\.|haptics\./, `${f} keeps its own shell`);
  }
});
