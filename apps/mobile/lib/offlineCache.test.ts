import { test } from "node:test";
import assert from "node:assert/strict";
import { fake, memoryFileSystem, relaunch } from "../test/node";
import { EPOCH_FILE, RESPONSE_EPOCH } from "./cacheEpoch";
import type { OutboxItem } from "./outbox";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/offlineCache.test.ts
//
// The real lib/offlineCache.ts and lib/outbox.ts on an in-memory disk. A "launch" is a fresh
// copy of the modules over the same disk. Copies are saved per user (gaps row 179).

const DIR = "file:///doc/offline-cache/";
const MARKER = `${DIR}${EPOCH_FILE}`;
const U1 = "65a1b2c3d4e5f60718293a41";
const U2 = "65a1b2c3d4e5f60718293a42";

const APP = { version: "2.9.2", build: "31" };
const APP_STAMP = "2.9.2 (31)";

const launch = (fs: ReturnType<typeof memoryFileSystem>, app = APP) => {
  fake("expo-file-system/legacy", fs.api);
  fake("expo-constants", { __esModule: true, default: { expoConfig: { version: app.version, ios: { buildNumber: app.build } } } });
  relaunch();
  return {
    cache: require("./offlineCache") as typeof import("./offlineCache"),
    outbox: require("./outbox") as typeof import("./outbox"),
  };
};

const legacyItem: OutboxItem = {
  clientId: "old-1", payload: { type: "expense", amount: 1200, clientId: "old-1" }, createdAt: 1, status: "queued",
};

/** The file name 2.8.5 gave a path (FNV-1a of the path alone). */
const legacyName = (path: string) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < path.length; i++) {
    hash ^= path.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${DIR}${(hash >>> 0).toString(36)}.json`;
};
const legacyEntry = (path: string, data: unknown, fetchedAt = Date.now()) => JSON.stringify({ v: 1, path, fetchedAt, data });

/** A disk as 2.8.5 left it: unowned responses and a queue, at the current epoch. */
const oldAppDisk = (epoch: number | null = RESPONSE_EPOCH) => {
  const fs = memoryFileSystem();
  fs.files.set(legacyName("/auth/me"), legacyEntry("/auth/me", { _id: U1 }));
  fs.files.set(legacyName("/categories"), legacyEntry("/categories", [{ _id: "c1" }]));
  fs.files.set(legacyName("/transactions?page=1"), legacyEntry("/transactions?page=1", { items: [] }));
  fs.files.set(`${DIR}outbox.${U1}.json`, JSON.stringify([legacyItem]));
  if (epoch !== null) fs.files.set(MARKER, JSON.stringify({ epoch, app: APP_STAMP }));
  return fs;
};

test("one user's saved copy is never served to another, or to no one", async () => {
  const { cache } = launch(memoryFileSystem());
  await cache.write("/accounts", [{ _id: "a1" }], U1);
  assert.deepEqual((await cache.read("/accounts", U1))?.data, [{ _id: "a1" }]);
  assert.equal(await cache.read("/accounts", U2), null);
  assert.equal(await cache.read("/accounts", null), null);
  await cache.write("/accounts", [{ _id: "b1" }], U2);
  assert.deepEqual((await cache.read("/accounts", U1))?.data, [{ _id: "a1" }]);
  assert.deepEqual((await cache.read("/accounts", U2))?.data, [{ _id: "b1" }]);
  await cache.write("/accounts", [{ _id: "x" }], null);
  assert.deepEqual((await cache.read("/accounts", U1))?.data, [{ _id: "a1" }]);
});

test("copies saved before 2.8.6 are misses for everyone, except a /auth/me whose own id is the user's", async () => {
  const { cache } = launch(oldAppDisk());
  assert.equal(await cache.read("/categories", U1), null);
  assert.equal(await cache.read("/transactions?page=1", U1), null);
  // The saved session proves whose it is, so an offline first launch of 2.8.6 stays signed in.
  assert.deepEqual((await cache.read("/auth/me", U1))?.data, { _id: U1 });
  assert.equal(await cache.read("/auth/me", U2), null);
});

test("prune deletes the unowned copies at once, old owned ones by age, and keeps the queue", async () => {
  const fs = oldAppDisk();
  const { cache, outbox } = launch(fs);
  await cache.write("/old", 1, U1);
  await cache.write("/new", 2, U1);
  const oldFile = [...fs.files.keys()].find((f) => fs.files.get(f)!.includes("\"/old\""))!;
  fs.files.set(oldFile, JSON.stringify({ ...JSON.parse(fs.files.get(oldFile)!), fetchedAt: Date.now() - 10_000 }));
  fs.files.set(`${DIR}junk.json`, "not json");
  await cache.prune(5_000);
  assert.equal(fs.files.has(legacyName("/categories")), false);
  assert.equal(fs.files.has(legacyName("/transactions?page=1")), false);
  assert.equal(fs.files.has(legacyName("/auth/me")), true);
  assert.equal(await cache.read("/old", U1), null);
  assert.equal((await cache.read("/new", U1))?.data, 2);
  assert.equal(fs.files.has(`${DIR}junk.json`), false);
  assert.deepEqual(await outbox.readOutbox(U1), [legacyItem]);
});

test("a signed-in launch prunes copies untouched for 14 days (gaps row 93)", async () => {
  const fs = oldAppDisk();
  const { cache } = launch(fs);
  const day = 86_400_000;
  assert.equal(cache.PRUNE_AFTER_MS, 14 * day);
  for (const [path, age] of [["/transactions?search=old", 15 * day], ["/transactions?search=recent", 13 * day]] as const) {
    await cache.write(path, path, U1);
    const file = [...fs.files.keys()].find((f) => fs.files.get(f)!.includes(`"${path}"`))!;
    fs.files.set(file, JSON.stringify({ ...JSON.parse(fs.files.get(file)!), fetchedAt: Date.now() - age }));
  }
  await cache.write("/auth/me", { _id: U1 }, U1);
  const me = [...fs.files.keys()].find((f) => fs.files.get(f)!.includes(`"owner":"${U1}"`) && fs.files.get(f)!.includes(`"/auth/me"`))!;
  fs.files.set(me, JSON.stringify({ ...JSON.parse(fs.files.get(me)!), fetchedAt: Date.now() - 60 * day }));
  await cache.prune(cache.PRUNE_AFTER_MS);
  assert.deepEqual((await cache.read("/auth/me", U1))?.data, { _id: U1 }, "the session is never pruned by age");
  assert.equal(await cache.read("/transactions?search=old", U1), null);
  assert.equal((await cache.read("/transactions?search=recent", U1))?.data, "/transactions?search=recent");
});

test("the first launch at a new epoch clears old responses once and keeps the signed-in user and the queue", async () => {
  const fs = oldAppDisk(null);
  const { cache, outbox } = launch(fs);
  assert.equal(await cache.read("/categories", U1), null);
  assert.deepEqual((await cache.read("/auth/me", U1))?.data, { _id: U1 });
  assert.equal(fs.files.has(legacyName("/categories")), false);
  assert.deepEqual(await outbox.readOutbox(U1), [legacyItem]);
  assert.deepEqual(JSON.parse(fs.files.get(MARKER)!), { epoch: RESPONSE_EPOCH, app: APP_STAMP });

  // Later launches don't clear again.
  await cache.write("/categories", [{ _id: "c2" }], U1);
  for (let i = 0; i < 3; i++) assert.deepEqual((await launch(fs).cache.read("/categories", U1))?.data, [{ _id: "c2" }]);
});

test("the first launch of a new build clears old responses once, with no epoch raised (gaps row 178)", async () => {
  // 2.9.1's marker: the current epoch and no app.
  const fs = oldAppDisk();
  fs.files.set(MARKER, JSON.stringify({ epoch: RESPONSE_EPOCH }));
  const { cache, outbox } = launch(fs);
  await cache.write("/categories", [{ _id: "c2" }], U1);
  assert.deepEqual((await launch(fs).cache.read("/categories", U1))?.data, [{ _id: "c2" }]);
  assert.deepEqual(JSON.parse(fs.files.get(MARKER)!), { epoch: RESPONSE_EPOCH, app: APP_STAMP });

  // The next build drops it, and keeps the signed-in user and the queue.
  const next = launch(fs, { version: "2.9.2", build: "32" });
  assert.equal(await next.cache.read("/categories", U1), null);
  assert.deepEqual((await next.cache.read("/auth/me", U1))?.data, { _id: U1 });
  assert.deepEqual(await outbox.readOutbox(U1), [legacyItem]);
  assert.deepEqual(JSON.parse(fs.files.get(MARKER)!), { epoch: RESPONSE_EPOCH, app: "2.9.2 (32)" });
});

test("a clear that fails leaves the marker unwritten, so the next launch tries again", async () => {
  const fs = oldAppDisk(null);
  fs.failing.add(legacyName("/categories"));
  const first = launch(fs);
  await first.cache.read("/auth/me", U1);
  assert.equal(fs.files.has(MARKER), false);

  fs.failing.clear();
  const second = launch(fs);
  await second.cache.read("/categories", U1);
  assert.equal(fs.files.has(MARKER), true);
  assert.equal(fs.files.has(legacyName("/categories")), false);
});

test("sign-out's clear keeps the queue and the marker", async () => {
  const fs = oldAppDisk();
  const { cache, outbox } = launch(fs);
  await cache.write("/accounts", [], U1);
  await cache.clearAll();
  assert.equal(await cache.read("/auth/me", U1), null);
  assert.equal(await cache.read("/accounts", U1), null);
  assert.deepEqual(await outbox.readOutbox(U1), [legacyItem]);
  assert.equal(fs.files.has(MARKER), true);

  await cache.write("/accounts", [{ _id: "a1" }], U2);
  assert.deepEqual((await launch(fs).cache.read("/accounts", U2))?.data, [{ _id: "a1" }]);
});

test("an entry with another shape version, path or owner reads as a miss", async () => {
  const fs = memoryFileSystem();
  const { cache } = launch(fs);
  await cache.write("/bills", ["b"], U1);
  const file = [...fs.files.keys()].find((f) => fs.files.get(f)!.includes("\"/bills\""))!;
  const entry = JSON.parse(fs.files.get(file)!);
  fs.files.set(file, JSON.stringify({ ...entry, v: 0 }));
  assert.equal(await cache.read("/bills", U1), null);
  fs.files.set(file, JSON.stringify({ ...entry, path: "/other" }));
  assert.equal(await cache.read("/bills", U1), null);
  fs.files.set(file, JSON.stringify({ ...entry, owner: U2 }));
  assert.equal(await cache.read("/bills", U1), null);
  fs.files.set(file, "{broken");
  assert.equal(await cache.read("/bills", U1), null);
});

test("a 2.6.0 queue file loads as it is; a missing or broken one is empty", async () => {
  const fs = memoryFileSystem();
  const { outbox } = launch(fs);
  fs.files.set(`${DIR}outbox.u1.json`, JSON.stringify([legacyItem]));
  assert.deepEqual(await outbox.readOutbox("u1"), [legacyItem]);
  assert.deepEqual(await outbox.readOutbox("u2"), []);
  fs.files.set(`${DIR}outbox.u3.json`, "[{");
  assert.deepEqual(await outbox.readOutbox("u3"), []);

  // Written back with the key the first send gave it; 2.6.0 ignores the extra fields.
  await outbox.writeOutbox("u1", [{ ...legacyItem, idempotencyKey: "k1" }]);
  assert.equal((await launch(fs).outbox.readOutbox("u1"))[0].idempotencyKey, "k1");
});

test("queue items are written with their shape version, still as a bare array (gaps row 178)", async () => {
  const fs = memoryFileSystem();
  const { outbox } = launch(fs);
  await outbox.writeOutbox("u1", [legacyItem]);
  const onDisk = JSON.parse(fs.files.get(`${DIR}outbox.u1.json`)!);
  assert.ok(Array.isArray(onDisk));
  assert.equal(onDisk[0].v, outbox.OUTBOX_VERSION);
  assert.deepEqual(await outbox.readOutbox("u1"), [{ ...legacyItem, v: outbox.OUTBOX_VERSION }]);
  // Not a queue file at all reads as empty rather than handing the store an object.
  fs.files.set(`${DIR}outbox.u2.json`, JSON.stringify({ items: [legacyItem] }));
  assert.deepEqual(await outbox.readOutbox("u2"), []);
});
