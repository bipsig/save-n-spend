import { test } from "node:test";
import assert from "node:assert/strict";
import { createKeyHolder, makeIdempotencyKey, sendKeyed, stableStringify } from "./idempotency";

test("a key is 26 characters and fits the server's clientId and key rules", () => {
  const key = makeIdempotencyKey();
  assert.match(key, /^[a-z0-9]{26}$/);
});

test("the same write gets the same key until reset; a changed body is a new key", () => {
  let n = 0;
  const holder = createKeyHolder(() => `key-${++n}`);
  const body = { slot: "lunch", items: [{ name: "poha", kcal: 250 }] };
  const first = holder.keyFor("POST", "/meals", body);
  assert.equal(holder.keyFor("POST", "/meals", { items: [{ kcal: 250, name: "poha" }], slot: "lunch" }), first);
  assert.notEqual(holder.keyFor("POST", "/meals", { ...body, slot: "dinner" }), first);
  holder.reset();
  assert.notEqual(holder.keyFor("POST", "/meals", body), first);
});

test("a failed send keeps the key for the retry; a success clears it", async () => {
  const seen: string[] = [];
  await assert.rejects(sendKeyed("meal:new", "POST", "/meals", { a: 1 }, async (k) => {
    seen.push(k);
    throw new Error("offline");
  }));
  await sendKeyed("meal:new", "POST", "/meals", { a: 1 }, async (k) => void seen.push(k));
  await sendKeyed("meal:new", "POST", "/meals", { a: 1 }, async (k) => void seen.push(k));
  assert.equal(seen[0], seen[1]);
  assert.notEqual(seen[1], seen[2]);
});

test("stableStringify sorts object keys at every depth", () => {
  assert.equal(stableStringify({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
});
