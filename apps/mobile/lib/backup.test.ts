import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/backup.test.ts

const reads: { path: string; opts?: { cache?: boolean } }[] = [];
let answer: () => Promise<unknown> = async () => ({ version: 1 });
const shared: string[] = [];

fake("@/lib/api", {
  get: async (path: string, opts?: { cache?: boolean }) => {
    reads.push({ path, opts });
    return answer();
  },
  post: async () => null,
  ApiError: class ApiError extends Error {},
});
fake("@/lib/reach", { UPLOAD_TIMEOUT_MS: 120_000 });
fake("@/lib/export", { dayStamp: () => "2026-11-22", shareFile: async (uri: string) => { shared.push(uri); } });
let picked = "{}";
fake("expo-document-picker", { getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: "file:///picked.json" }] }) });
fake("expo-file-system/legacy", { cacheDirectory: "file:///cache/", EncodingType: { UTF8: "utf8" }, writeAsStringAsync: async () => {}, readAsStringAsync: async () => picked });
fake("expo-sharing", { isAvailableAsync: async () => true, shareAsync: async (uri: string) => { shared.push(uri); } });

const backup = require("./backup") as typeof import("./backup");

test("a backup is read from the server only, never the saved copy (gaps row 8)", async () => {
  await backup.exportBackup();
  assert.deepEqual(reads, [{ path: "/backup", opts: { cache: false } }]);
  assert.deepEqual(shared, ["file:///cache/save-n-spend-backup-2026-11-22.json"]);
});

test("no answer makes no file", async () => {
  shared.length = 0;
  answer = async () => { throw new Error("You're offline"); };
  await assert.rejects(backup.exportBackup(), /offline/);
  assert.deepEqual(shared, []);
});

test("a picked file is counted over every backed-up collection; one an older file leaves out is 0 (gaps row 140)", async () => {
  const doc = { _id: "65a1b2c3d4e5f60718293a4b" };
  picked = JSON.stringify({ version: 1, exportedAt: "2026-12-01T00:00:00.000Z", accounts: [doc], trips: [doc, doc], goalContributionLogs: [doc], recurringDismissals: [doc, doc, doc] });
  const file = await backup.pickBackupFile();
  assert.deepEqual(file?.counts, {
    accounts: 1, categories: 0, transactions: 0, budgets: 0, bills: 0, goals: 0,
    trips: 2, tripExpenses: 0, goalContributionLogs: 1, expectedIncomes: 0, recurringDismissals: 3,
  });
});
