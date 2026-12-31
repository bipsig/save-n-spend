import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "zustand/vanilla";
import type { HighlightsPayload, IHighlight } from "@save-n-spend/types";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/highlights.test.ts

const keychain = new Map<string, string>();
fake("expo-secure-store", {
  getItemAsync: async (k: string) => keychain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { keychain.set(k, v); },
  deleteItemAsync: async (k: string) => { keychain.delete(k); },
});
const session = createStore<{ user: { _id: string } | null }>(() => ({ user: { _id: "u1" } }));
fake("@/store/session", { useSession: session });
fake("@/lib/query/useApiQuery", { useApiQuery: () => ({}) });

const hl = require("./highlights") as typeof import("./highlights");
const { SEEN_KEYS, perUserKey } = require("./perUser") as typeof import("./perUser");

const DAY = 24 * 60 * 60 * 1000;
const card = (key: string): IHighlight => ({ ruleId: key, key, severity: "notice", title: key, body: "", materiality: 0 });
const payload = (generatedAt: string, keys: string[]): HighlightsPayload =>
  ({ highlights: keys.map(card), generatedAt, timeZone: "Asia/Kolkata" });
const stored = () => JSON.parse(keychain.get(perUserKey(SEEN_KEYS.highlights, "u1")) ?? "null");

test("every screen shares one set of dismissals, read once (SNS-108)", async () => {
  keychain.clear();
  session.setState({ user: { _id: "u1" } });
  // Home and Insights mount together and both ask for the account's dismissals.
  await Promise.all([hl.loadDismissed("u1"), hl.loadDismissed("u1")]);
  const now = Date.parse("2026-12-31T06:00:00Z");
  hl.dismissHighlight("u1", "a", now);
  hl.dismissHighlight("u1", "b", now);
  assert.deepEqual(hl.useDismissedHighlights.getState().map, { a: now, b: now }, "the second dismissal keeps the first");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(stored(), { a: now, b: now });
  const shown = hl.visibleHighlights(payload("2026-12-31T05:00:00Z", ["a", "b", "c"]), hl.useDismissedHighlights.getState().map!, new Date(now));
  assert.deepEqual(shown.map((h) => h.key), ["c"]);
});

test("signing out drops the shared copy; the next account reads its own", async () => {
  session.setState({ user: null });
  assert.deepEqual(hl.useDismissedHighlights.getState(), { userId: null, map: null });
  session.setState({ user: { _id: "u2" } });
  await hl.loadDismissed("u2");
  assert.deepEqual(hl.useDismissedHighlights.getState(), { userId: "u2", map: {} });
  hl.dismissHighlight("u1", "x");
  assert.deepEqual(hl.useDismissedHighlights.getState().map, {}, "a dismissal for another account is ignored");
});

test("a dismissal holds for a week", () => {
  const now = new Date("2026-12-31T06:00:00Z");
  const p = payload("2026-12-31T05:00:00Z", ["a"]);
  assert.equal(hl.visibleHighlights(p, { a: now.getTime() - 6 * DAY }, now).length, 0);
  assert.equal(hl.visibleHighlights(p, { a: now.getTime() - 7 * DAY }, now).length, 1);
});

test("a saved copy shows only on the day it was worked out, in its own zone (SNS-299)", () => {
  // 19:00 UTC on 30 Dec is already 31 Dec in Kolkata.
  assert.equal(hl.isFromToday(payload("2026-12-30T19:00:00Z", []), new Date("2026-12-31T10:00:00Z")), true);
  assert.equal(hl.isFromToday(payload("2026-12-30T17:00:00Z", []), new Date("2026-12-31T10:00:00Z")), false);
  // Offline just after midnight: yesterday's answer shows nothing.
  assert.deepEqual(hl.visibleHighlights(payload("2026-12-30T12:00:00Z", ["a"]), {}, new Date("2026-12-30T18:35:00Z")), []);
  assert.deepEqual(hl.visibleHighlights(payload("2026-12-30T12:00:00Z", ["a"]), {}, new Date("2026-12-30T18:25:00Z")).map((h) => h.key), ["a"]);
  assert.deepEqual(hl.visibleHighlights(null, {}), []);
});
