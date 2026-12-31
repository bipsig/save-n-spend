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
  assert.deepEqual([s.draft, s.linked[app.linkKey({ crashRef: "Y8GUXG" })]], [plain, crash]);
  assert.equal(app.sameLink(crash, { crashRef: "Y8GUXG" }), true);
  assert.equal(app.sameLink(crash, { crashRef: "QBCHUW" }), false, "another crash starts blank");
  assert.equal(app.sameLink(crash, { followsUp: "abc" }), false);

  s.clearDraft("linked", crash);
  await settle();
  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u4");
  assert.deepEqual([app.useFeedbackStore.getState().draft, app.useFeedbackStore.getState().linked], [plain, {}], "sending the crash report leaves the plain draft");
});

test("a second crash's prefilled draft doesn't replace the first, unsent one (gaps row 260 F2)", async () => {
  const fs = memoryFileSystem();
  let app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u5");
  const base = { kind: "bug" as const, title: "", body: "", screen: null, unticked: [], followsUp: null, crashRef: null, key: null, signature: null };
  const first = { ...base, crashRef: "Y8GUXG", body: "Opened Insights then it closed" };
  const second = { ...base, crashRef: "QBCHUW", body: "Tapped export" };
  app.useFeedbackStore.getState().saveDraft(first, "linked");
  app.useFeedbackStore.getState().saveDraft(second, "linked");
  await settle();

  app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u5");
  const { linked } = app.useFeedbackStore.getState();
  assert.equal(linked[app.linkKey({ crashRef: "Y8GUXG" })]?.body, "Opened Insights then it closed");
  assert.equal(linked[app.linkKey({ crashRef: "QBCHUW" })]?.body, "Tapped export");

  for (let i = 0; i < 6; i++) app.useFeedbackStore.getState().saveDraft({ ...base, followsUp: `r${i}` }, "linked");
  assert.equal(Object.keys(app.useFeedbackStore.getState().linked).length, 5, "only the newest five are kept");
});

test("a file from before 2.9.x with one linked draft still opens it for its link", async () => {
  const fs = memoryFileSystem();
  const old = { kind: "bug", title: "", body: "Old text", screen: null, unticked: [], followsUp: null, crashRef: "Y8GUXG", key: null, signature: null };
  fs.files.set(`${fs.documentDirectory}feedback-u6.json`, JSON.stringify({ draft: null, linked: old, seen: {} }));
  const app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u6");
  assert.equal(app.useFeedbackStore.getState().linked[app.linkKey({ crashRef: "Y8GUXG" })]?.body, "Old text");
});

test("a missing or broken file is an empty start, never a crash", async () => {
  const fs = memoryFileSystem();
  fs.files.set(`${fs.documentDirectory}feedback-u3.json`, "{not json");
  const app = launch(fs);
  await app.useFeedbackStore.getState().hydrate("u3");
  assert.equal(app.useFeedbackStore.getState().draft, null);
  assert.deepEqual(app.useFeedbackStore.getState().seen, {});
});
