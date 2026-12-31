import { test } from "node:test";
import assert from "node:assert/strict";
import { EPOCH_FILE, RESPONSE_EPOCH, appStamp, filesToClear, isKeptFile, needsClear, parseEpoch } from "./cacheEpoch";

const APP = appStamp("2.9.2", "31");

test("a cache with no marker (2.6.0, 2.7.x, or a fresh install) is cleared once", () => {
  assert.equal(needsClear(parseEpoch(null), APP), true);
});

test("an unreadable or older marker is cleared; the current one is left alone", () => {
  assert.equal(needsClear(parseEpoch("not json"), APP), true);
  assert.equal(needsClear(parseEpoch(JSON.stringify({ epoch: RESPONSE_EPOCH - 1, app: APP })), APP), true);
  assert.equal(needsClear(parseEpoch(JSON.stringify({ epoch: RESPONSE_EPOCH, app: APP })), APP), false);
  assert.equal(needsClear(parseEpoch(JSON.stringify({ epoch: "2", app: APP })), APP), true);
});

test("a new version or build clears the cache once, with no hand-raised epoch (gaps row 178)", () => {
  // 2.9.1 wrote the epoch alone.
  assert.deepEqual(parseEpoch(JSON.stringify({ epoch: RESPONSE_EPOCH })), { epoch: RESPONSE_EPOCH, app: null });
  assert.equal(needsClear(parseEpoch(JSON.stringify({ epoch: RESPONSE_EPOCH })), APP), true);
  assert.equal(needsClear({ epoch: RESPONSE_EPOCH, app: appStamp("2.9.2", "30") }, APP), true);
  assert.equal(needsClear({ epoch: RESPONSE_EPOCH, app: appStamp("2.9.1", "31") }, APP), true);
  assert.equal(appStamp(undefined, null), "? (?)");
});

test("the clear deletes cached responses only", () => {
  const names = ["1a2b.json", "outbox.65a1.json", EPOCH_FILE, "me.json", "zz9.json"];
  assert.deepEqual(filesToClear(names, ["me.json"]), ["1a2b.json", "zz9.json"]);
});

test("sign-out's clear keeps the queue and the marker, so the upgrade never runs twice", () => {
  assert.equal(isKeptFile("outbox.65a1.json"), true);
  assert.equal(isKeptFile(EPOCH_FILE), true);
  assert.equal(isKeptFile("1a2b.json"), false);
});
