import { test } from "node:test";
import assert from "node:assert/strict";
import type { ApiErrorCode } from "@snack-n-sweat/types";
import { fake } from "../test/node";

fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
const { errorFromResponse, offlineError } = require("./api/error") as typeof import("./api/error");
const { drainQueue } = require("./outboxDrain") as typeof import("./outboxDrain");
const { MAX_ITEMS, idOf, pathOf, syncReplansReminders, withEntry, withoutSent } = require("./outbox") as typeof import("./outbox");
type OutboxItem = import("./outbox").OutboxItem;
type OutboxEntry = import("./outbox").OutboxEntry;

const refusal = (status: number, code: ApiErrorCode, retryAfter: string | null = null) =>
  errorFromResponse(status, JSON.stringify({ success: false, statusCode: status, code, message: "A day can have up to 50 meals", data: null, requestId: "7K2QXB" }), retryAfter);

const item = { name: "poha", foodId: null, source: "guess" as const, qty: 1, unit: "plate", grams: 250, kcal: 300 };
const meal = (clientId: string): OutboxEntry => ({ kind: "meal", body: { clientId, eatenAt: "2026-12-29T15:15:00.000Z", slot: "dinner", parser: "rules", items: [item], text: "poha" } });
const workout = (clientId: string): OutboxEntry => ({ kind: "workout", body: { clientId, at: "2026-12-29T13:00:00.000Z", kind: "run", minutes: 30, effort: "moderate" } });
const water = (day: string, glasses: number): OutboxEntry => ({ kind: "water", day, body: { glasses } });
const weight = (day: string, weightG: number): OutboxEntry => ({ kind: "weight", day, body: { weightG } });

let keys = 0;
const queueOf = (...entries: OutboxEntry[]): OutboxItem[] =>
  entries.reduce<OutboxItem[]>((items, e) => withEntry(items, e, `key-${++keys}`, keys)!, []);

type Answer = "ok" | Error | ((sent: OutboxItem) => void);

/** An in-memory queue; `answers` are what the server says to each send in turn. */
const harness = (items: OutboxItem[], answers: Answer[], attempt = 0) => {
  let state = items.map((i) => ({ ...i }));
  const saved: OutboxItem[][] = [];
  const sent: { id: string; key: string; method: string; path: string; body: unknown }[] = [];
  const deps = {
    items: () => state,
    update: (fn: (i: OutboxItem[]) => OutboxItem[]) => { state = fn(state); },
    save: async () => { saved.push(state.map((i) => ({ ...i }))); },
    send: async (i: OutboxItem) => {
      sent.push({ id: i.id, key: i.idempotencyKey, ...pathOf(i), body: i.body });
      const answer = answers.shift() ?? "ok";
      if (typeof answer === "function") return answer(i);
      if (answer !== "ok") throw answer;
    },
    attempt,
  };
  return { deps, sent, saved, state: () => state, set: (next: OutboxItem[]) => { state = next; } };
};

test("each kind goes to its own route, oldest first, and leaves the queue once it lands", async () => {
  const h = harness(queueOf(meal("m1abcdefgh"), workout("w1abcdefgh"), weight("2026-12-29", 71400), water("2026-12-29", 6)), []);
  const r = await drainQueue(h.deps);
  assert.deepEqual(h.sent.map((s) => `${s.method} ${s.path}`), ["POST /meals", "POST /workouts", "PUT /weights/2026-12-29", "PUT /water/2026-12-29"]);
  assert.deepEqual(r.synced.map((s) => s.kind), ["meal", "workout", "weight", "water"]);
  assert.deepEqual(h.state(), []);
  // A second drain sends nothing.
  const again = await drainQueue(h.deps);
  assert.equal(h.sent.length, 4);
  assert.equal(again.synced.length, 0);
});

test("one key per entry on every try, across a retry and a relaunch", async () => {
  const h = harness(queueOf(meal("m1abcdefgh")), [offlineError()]);
  const first = await drainQueue(h.deps);
  assert.ok(first.retry);
  assert.equal(first.attempt, 1);
  assert.equal(h.state()[0].status, "queued");
  // What the file holds is what the next launch reads.
  const relaunched = harness(h.state(), [], first.attempt);
  const second = await drainQueue(relaunched.deps);
  assert.equal(second.synced.length, 1);
  assert.equal(second.attempt, 0);
  assert.equal(relaunched.sent[0].key, h.sent[0].key);
});

test("a meal the server already has (an earlier try landed) counts as synced", async () => {
  const h = harness(queueOf(meal("m1abcdefgh"), meal("m2abcdefgh")), [refusal(409, "duplicate"), "ok"]);
  const r = await drainQueue(h.deps);
  assert.equal(r.synced.length, 2);
  assert.deepEqual(h.state(), []);
});

test("a refusal fails that entry with its reason, and the rest still goes", async () => {
  const h = harness(queueOf(meal("bad-abcdefgh"), meal("good-abcdefg")), [refusal(409, "limit_reached"), "ok"]);
  const r = await drainQueue(h.deps);
  assert.equal(r.synced.length, 1);
  assert.equal(r.retry, null);
  assert.deepEqual(h.state().map((i) => [i.id, i.status, i.errorCode, i.error]), [["meal:bad-abcdefgh", "failed", "limit_reached", "A day can have up to 50 meals"]]);
  // A failed entry is never sent again on its own.
  await drainQueue(h.deps);
  assert.equal(h.sent.length, 2);
});

test("no answer stops the pass in order; paused waits and says so", async () => {
  const h = harness(queueOf(meal("m1abcdefgh"), meal("m2abcdefgh")), [refusal(503, "paused")]);
  const r = await drainQueue(h.deps);
  assert.deepEqual(r.retry, { delayMs: 300_000, wait: true });
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.state().map((i) => i.status), ["queued", "queued"]);
});

test("signed out, a closed account or a newer notice leaves the file as it was", async () => {
  for (const err of [refusal(401, "unauthenticated"), refusal(403, "consent_update_required")]) {
    const items = queueOf(meal("m1abcdefgh"), water("2026-12-29", 3));
    const h = harness(items, [err]);
    const r = await drainQueue(h.deps);
    assert.deepEqual([r.stopped, r.synced.length, r.retry], [true, 0, null]);
    assert.deepEqual(h.state(), items);
    assert.equal(h.saved.length, 0);
  }
});

test("water taps for a day coalesce to the last count, with a new key for the new body", () => {
  let items = queueOf(water("2026-12-29", 3), meal("m1abcdefgh"));
  const firstKey = items[0].idempotencyKey;
  items = withEntry(items, water("2026-12-29", 4), "key-new", 99)!;
  items = withEntry(items, water("2026-12-29", 5), "key-newer", 100)!;
  assert.equal(items.length, 2);
  assert.equal(items[0].id, "water:2026-12-29", "keeps its place in the queue");
  assert.deepEqual(items[0].kind === "water" && items[0].body, { glasses: 5 });
  assert.notEqual(items[0].idempotencyKey, firstKey);
  // A second weight the same day replaces the first; another day is its own entry.
  items = withEntry(withEntry(items, weight("2026-12-29", 71400), "w1", 1)!, weight("2026-12-29", 71200), "w2", 2)!;
  items = withEntry(items, weight("2026-12-28", 71600), "w3", 3)!;
  assert.deepEqual(items.filter((i) => i.kind === "weight").map((i) => [i.id, i.kind === "weight" && i.body.weightG]), [["weight:2026-12-29", 71200], ["weight:2026-12-28", 71600]]);
});

test("a tap that replaces water in flight goes next, not lost with the one that landed", async () => {
  const h = harness(queueOf(water("2026-12-29", 3)), [
    // While 3 is on its way, the user taps to 4.
    () => h.set(withEntry(h.state(), water("2026-12-29", 4), "key-tap", 50)!),
    "ok",
  ]);
  const r = await drainQueue(h.deps);
  assert.deepEqual(h.sent.map((s) => s.body), [{ glasses: 3 }, { glasses: 4 }]);
  assert.equal(r.synced.length, 2);
  assert.deepEqual(h.state(), []);
});

test("withoutSent leaves a replaced body; the queue holds at most 50 entries", () => {
  const items = queueOf(water("2026-12-29", 3));
  assert.deepEqual(withoutSent(items, { id: "water:2026-12-29", idempotencyKey: "someone-else" }), items);
  let full: OutboxItem[] = [];
  for (let i = 0; i < MAX_ITEMS; i++) full = withEntry(full, meal(`meal-${String(i).padStart(6, "0")}`), `k${i}`, i)!;
  assert.equal(withEntry(full, meal("one-more-abc"), "k", 1), null);
  // A replacement still fits: it doesn't add an entry.
  assert.ok(withEntry([...full.slice(1), ...queueOf(water("2026-12-29", 1))], water("2026-12-29", 2), "k", 1));
  assert.equal(idOf(workout("w1abcdefgh")), "workout:w1abcdefgh");
});

test("a synced glass of water re-plans reminders as a meal or a weight does; a workout alone doesn't", () => {
  assert.equal(syncReplansReminders([water("2026-12-29", 8)]), true, "the offline glass that reached the goal");
  assert.equal(syncReplansReminders([meal("m1abcdefgh")]), true);
  assert.equal(syncReplansReminders([weight("2026-12-29", 70000)]), true);
  assert.equal(syncReplansReminders([workout("w1abcdefgh")]), false);
  assert.equal(syncReplansReminders([workout("w1abcdefgh"), water("2026-12-29", 8)]), true);
  assert.equal(syncReplansReminders([]), false);
});
