import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";

// An in-memory documents folder.
const files = new Map<string, string>();
fake("expo-file-system/legacy", {
  documentDirectory: "file:///docs/",
  getInfoAsync: async (p: string) => ({ exists: files.has(p) }),
  readAsStringAsync: async (p: string) => {
    if (!files.has(p)) throw new Error("missing");
    return files.get(p) as string;
  },
  writeAsStringAsync: async (p: string, s: string) => void files.set(p, s),
  deleteAsync: async (p: string) => void files.delete(p),
});
fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });

const d = require("./draft") as typeof import("./draft");
const FILE = "file:///docs/snw-workout-draft.json";
const HOUR = 60 * 60 * 1000;
const T0 = Date.parse("2026-12-30T13:40:00.000Z"); // 7:10 pm in Kolkata

const draft = (over: Partial<import("./draft").WorkoutDraft> = {}): import("./draft").WorkoutDraft => ({
  v: 1, clientId: "k-draft-1", startedAt: T0, savedAt: T0, kind: "gym", sport: null, minutes: 50, custom: true, effort: "moderate",
  exercises: [
    { key: "bench_press", name: "Bench press", measure: "weight", bodyweight: false, showAdded: false, sets: [{ reps: "12", kg: "40", time: "", added: "" }, { reps: "10", kg: "45", time: "", added: "" }] },
    { key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, showAdded: false, sets: [{ reps: "20", kg: "", time: "", added: "" }] },
  ],
  alsoRoutine: false, routineName: "", ...over,
});

test("a draft is written, read back as it was, and its Carry on card says when it started", async () => {
  files.clear();
  await d.writeDraft(draft());
  assert.ok(files.has(FILE));
  assert.deepEqual(await d.readDraft(T0 + HOUR), draft());
  assert.deepEqual(d.carryOnLines(draft(), "Asia/Kolkata"), { title: "Carry on from 7:10 pm", line: "Gym · 2 exercises · 3 sets so far" });
  assert.equal(d.carryOnLines(draft({ exercises: draft().exercises.slice(1) }), "Asia/Kolkata").line, "Gym · 1 exercise · 1 set so far");
});

test("a draft expires at 12 hours and is removed", async () => {
  files.clear();
  await d.writeDraft(draft());
  assert.ok(await d.readDraft(T0 + 12 * HOUR - 1), "just under 12 hours still comes back");
  assert.equal(await d.readDraft(T0 + 12 * HOUR), null);
  assert.equal(files.has(FILE), false, "an expired draft is deleted");
  // Counted from the last change, not the start.
  await d.writeDraft(draft({ savedAt: T0 + 11 * HOUR }));
  assert.ok(await d.readDraft(T0 + 20 * HOUR));
});

test("no exercise, a broken file or a clock that went back: nothing to carry on with", async () => {
  files.clear();
  await d.writeDraft(draft({ exercises: [] }));
  assert.equal(files.has(FILE), false, "a draft with no exercise isn't kept");
  files.set(FILE, "{not json");
  assert.equal(await d.readDraft(T0), null);
  assert.equal(files.has(FILE), false);
  files.set(FILE, JSON.stringify({ ...draft(), v: 2 }));
  assert.equal(await d.readDraft(T0), null);
  files.set(FILE, JSON.stringify(draft({ savedAt: T0 + 2 * HOUR })));
  assert.equal(await d.readDraft(T0), null, "saved in the future");
});

test("saving clears the draft", async () => {
  files.clear();
  await d.writeDraft(draft());
  await d.clearDraft();
  assert.equal(await d.readDraft(T0), null);
  await d.clearDraft();
});
