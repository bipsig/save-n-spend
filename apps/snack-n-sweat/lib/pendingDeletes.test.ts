import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";
import type { DayReply, Meal } from "@snack-n-sweat/types";

fake("react-native", { AccessibilityInfo: { announceForAccessibility: () => {} } });
fake("expo-haptics", { impactAsync: async () => {}, selectionAsync: async () => {}, notificationAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} });
const { usePendingDeletes, deleteWithUndo } = require("@/store/pendingDeletes") as typeof import("@/store/pendingDeletes");
const { useToast } = require("@/store/toast") as typeof import("@/store/toast");
const { withoutPending } = require("./today") as typeof import("./today");

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a delete hides its key at once and sends after the window, with one idempotency key", async () => {
  const sent: string[] = [];
  usePendingDeletes.getState().schedule("meal:m1", "lunch", async (key) => void sent.push(key), 20);
  assert.equal(usePendingDeletes.getState().keys.has("meal:m1"), true);
  assert.equal(sent.length, 0);
  await tick(40);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^[a-z0-9]{26}$/);
  assert.equal(usePendingDeletes.getState().keys.has("meal:m1"), false);
});

test("Undo cancels: the call is never made and the row is back", async () => {
  let sent = 0;
  usePendingDeletes.getState().schedule("meal:m2", "lunch", async () => void sent++, 20);
  usePendingDeletes.getState().cancel("meal:m2");
  await tick(40);
  assert.equal(sent, 0);
  assert.equal(usePendingDeletes.getState().keys.has("meal:m2"), false);
});

test("a refused delete brings the row back and says so", async () => {
  usePendingDeletes.getState().schedule("workout:w1", "badminton", async () => { throw new Error("Snack n Sweat is paused."); }, 10);
  await tick(30);
  assert.equal(usePendingDeletes.getState().keys.has("workout:w1"), false);
  assert.equal(useToast.getState().current?.message, "Snack n Sweat is paused.");
  assert.equal(useToast.getState().current?.tone, "error");
  useToast.getState().dismiss();
});

test("the toast names what went and offers Undo, which cancels it", async () => {
  let sent = 0;
  deleteWithUndo("meal:m3", "Lunch", async () => void sent++);
  const shown = useToast.getState().current;
  assert.equal(shown?.message, "Lunch deleted");
  assert.equal(shown?.action?.label, "Undo");
  shown?.action?.onPress();
  assert.equal(usePendingDeletes.getState().keys.has("meal:m3"), false);
  useToast.getState().dismiss();
  assert.equal(sent, 0);
});

test("signing out sends every pending delete at once", async () => {
  const sent: string[] = [];
  usePendingDeletes.getState().schedule("meal:a", "lunch", async () => void sent.push("a"), 10_000);
  usePendingDeletes.getState().schedule("workout:b", "run", async () => void sent.push("b"), 10_000);
  await usePendingDeletes.getState().flushAll();
  assert.deepEqual(sent.sort(), ["a", "b"]);
  assert.equal(usePendingDeletes.getState().keys.size, 0);
});

test("Today's figures drop by what is pending, to what /day will say once it lands", () => {
  const meal = (id: string, kcal: number) => ({ _id: id, kcal, slot: "lunch", eatenAt: "2026-12-28T07:00:00Z", items: [] }) as unknown as Meal;
  const day = {
    kcal: { eaten: 980, target: 2000 },
    burned: { kcal: 580, workouts: 2 },
    meals: [meal("m1", 600), meal("m2", 380)],
    workouts: { today: 3, week: 3, goal: 4 },
  } as Pick<DayReply, "kcal" | "burned" | "meals" | "workouts">;
  const workouts = [{ _id: "w1", kcalBurned: 290 }, { _id: "w2", kcalBurned: null }, { _id: "w3", kcalBurned: 290 }];
  const shown = withoutPending(day, workouts, new Set(["meal:m1", "workout:w1", "workout:w2"]));
  assert.equal(shown.eaten, 380);
  assert.deepEqual(shown.meals.map((m) => m._id), ["m2"]);
  assert.deepEqual(shown.burned, { kcal: 290, workouts: 1 });
  assert.equal(shown.week, 1);
  assert.deepEqual(shown.workouts.map((w) => w._id), ["w3"]);
});
