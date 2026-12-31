import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/reach.test.ts
//
// Gaps row 337: Hermes has no DOMException, so the deadline and the outside abort must reject
// with plain Errors carrying the same names.

fake("@/lib/apiBase", { HEALTH_URL: "http://127.0.0.1:1/health" });
const { fetchText } = require("./reach") as typeof import("./reach");

const g = globalThis as { DOMException?: unknown; fetch: typeof fetch };
const saved = { DOMException: g.DOMException, fetch: g.fetch };
beforeEach(() => {
  delete g.DOMException;
  // A server that never answers and ignores the abort.
  g.fetch = (() => new Promise<Response>(() => {})) as typeof fetch;
  mock.timers.enable({ apis: ["setTimeout"] });
});
afterEach(() => {
  mock.timers.reset();
  g.DOMException = saved.DOMException;
  g.fetch = saved.fetch;
});

const outcome = (p: Promise<unknown>) => p.then(() => "resolved", (e: unknown) => e);

test("a request past its deadline rejects with a TimeoutError, with no DOMException about", async () => {
  const result = outcome(fetchText("http://127.0.0.1:1/x", {}, 1_000));
  mock.timers.tick(1_000);
  const err = (await result) as Error;
  assert.ok(err instanceof Error);
  assert.equal(err.name, "TimeoutError");
});

test("an outside abort with no reason (as React Native's signal has none) rejects with an AbortError", async () => {
  let onAbort: () => void = () => {};
  const signal = {
    aborted: false,
    reason: undefined,
    addEventListener: (_type: string, fn: () => void) => { onAbort = fn; },
    removeEventListener: () => {},
  } as unknown as AbortSignal;
  const result = outcome(fetchText("http://127.0.0.1:1/x", {}, 1_000, signal));
  onAbort();
  const err = (await result) as Error;
  assert.ok(err instanceof Error);
  assert.equal(err.name, "AbortError");
});
