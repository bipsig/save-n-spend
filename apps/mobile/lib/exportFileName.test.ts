import { test } from "node:test";
import assert from "node:assert/strict";
import { exportFileName, periodSlug } from "./exportFileName";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/exportFileName.test.ts

const TODAY = "2026-11-14";

test("a file is named for the report and the period it covers (gaps row 71)", () => {
  assert.equal(exportFileName("transactions", "2026-10-01", "2026-10-31", TODAY), "save-n-spend-transactions-2026-10", "last month, exported on 14 Nov");
  assert.equal(exportFileName("transactions", "2026-11-01", "2026-11-14", TODAY), "save-n-spend-transactions-2026-11", "this month so far");
  assert.equal(exportFileName("transactions", "2026-11-13", "2026-11-13", TODAY), "save-n-spend-transactions-2026-11-13");
  assert.equal(exportFileName("transactions", "2026-11-09", "2026-11-14", TODAY), "save-n-spend-transactions-2026-11-09_to_2026-11-14", "a week");
  assert.equal(exportFileName("insights", "2026-01-01", "2026-11-14", TODAY), "save-n-spend-insights-2026");
  assert.equal(exportFileName("transactions", null, null, TODAY), "save-n-spend-transactions-all-to-2026-11-14");
  assert.equal(exportFileName("Investments PPF (Bank)", "2025-04", "2026-03", TODAY), "save-n-spend-investments-ppf-bank-2025-04_to_2026-03");
  assert.equal(exportFileName("investments", "2025-01", "2025-12", TODAY), "save-n-spend-investments-2025");
  assert.equal(exportFileName("backup", TODAY, TODAY, TODAY), "save-n-spend-backup-2026-11-14");
});

test("two periods exported on one day never share a name", () => {
  const names = [["2026-10-01", "2026-10-31"], ["2026-11-01", "2026-11-14"], ["2026-11-14", "2026-11-14"], ["2026-01-01", "2026-11-14"]]
    .map(([s, e]) => exportFileName("transactions", s, e, TODAY));
  assert.equal(new Set(names).size, names.length);
  assert.equal(periodSlug("2026-02", "2026-02"), "2026-02");
});
