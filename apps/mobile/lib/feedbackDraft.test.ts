import { test } from "node:test";
import assert from "node:assert/strict";
import { fake, memoryFileSystem, relaunch } from "../test/node";

// store/feedback: the form's draft and seen marks survive a relaunch, per account, and go on
// sign-out. Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/feedbackDraft.test.ts

const launch = (fs: ReturnType<typeof memoryFileSystem>) => {
  fake("expo-file-system/legacy", fs.api);
  relaunch();
  return require("../store/feedback") as typeof import("../store/feedback");
};

const settle = () => new Promise((r) => setTimeout(r, 450));

test("draft round-trip: what was typed comes back after a relaunch, only for its account, and is gone after sending or signing out", async () => {
  const fs = memoryFileSystem();
  let app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u1");
  const draft = { kind: "bug" as const, title: "Calendar skips 31 Dec", body: "Goes from 30 Dec to 1 Jan", screen: "cashFlow" as const, unticked: ["model" as const], followsUp: null, crashRef: null, key: "k1", signature: null };
  app.useFeedbackStore.getState().saveDraft(draft);
  app.useFeedbackStore.getState().markSeen("r1", "2026-12-27T10:00:00.000Z");
  await settle();

  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u1");
  assert.deepEqual(app.useFeedbackStore.getState().draft, draft);
  assert.deepEqual(app.useFeedbackStore.getState().seen, { r1: "2026-12-27T10:00:00.000Z" });

  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u2");
  assert.equal(app.useFeedbackStore.getState().draft, null, "another account starts blank");

  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u1");
  app.useFeedbackStore.getState().clearDraft();
  await settle();
  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u1");
  assert.equal(app.useFeedbackStore.getState().draft, null, "sent: cleared");
  assert.deepEqual(app.useFeedbackStore.getState().seen, { r1: "2026-12-27T10:00:00.000Z" }, "seen marks stay");

  await app.clearFeedbackFor("u1");
  assert.equal([...fs.files.keys()].filter((f) => f.includes("feedback-u1")).length, 0);
});

test("a crash or follow-up draft has its own slot: the plain draft survives it, and it comes back only for the same link", async () => {
  const fs = memoryFileSystem();
  let app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u4");
  const plain = { kind: "idea" as const, title: "Dark widgets", body: "Half typed", screen: null, unticked: [], followsUp: null, crashRef: null, key: "k1", signature: null };
  const crash = { ...plain, kind: "bug" as const, title: "It crashed", body: "Opened Insights", crashRef: "Y8GUXG", key: "k2" };
  app.useFeedbackStore.getState().saveDraft(plain);
  app.useFeedbackStore.getState().saveDraft(crash, "linked");
  await settle();

  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u4");
  const s = app.useFeedbackStore.getState();
  assert.deepEqual([s.draft, s.linked], [plain, crash]);
  assert.equal(app.sameLink(crash, { crashRef: "Y8GUXG" }), true);
  assert.equal(app.sameLink(crash, { crashRef: "QBCHUW" }), false, "another crash starts blank");
  assert.equal(app.sameLink(crash, { followsUp: "abc" }), false);

  s.clearDraft("linked");
  await settle();
  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u4");
  assert.deepEqual([app.useFeedbackStore.getState().draft, app.useFeedbackStore.getState().linked], [plain, null], "sending the crash report leaves the plain draft");
});

test("a missing or broken file is an empty start, never a crash", async () => {
  const fs = memoryFileSystem();
  fs.files.set(`${fs.documentDirectory}feedback-u3.json`, "{not json");
  const app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u3");
  assert.equal(app.useFeedbackStore.getState().draft, null);
  assert.deepEqual(app.useFeedbackStore.getState().seen, {});
});
