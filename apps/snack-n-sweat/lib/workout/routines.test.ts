import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });
const { fillPrint } = require("./routines") as typeof import("./routines");
type FillShape = import("./routines").FillShape;

test("the Undo the fill card ends at the first edit after the fill, and not before (SNW-145)", () => {
  const set = { reps: "25", kg: "", time: "", added: "" };
  const filled: FillShape = {
    kind: "gym", sport: null, minutes: 50, custom: true, effort: "moderate",
    exercises: [{ key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, showAdded: false, sets: [set, { ...set, reps: "20" }] }],
  };
  const after = fillPrint(filled);
  assert.equal(fillPrint({ ...filled, routineId: undefined }), after, "the fill itself, as the screen reads it back");
  assert.equal(fillPrint(JSON.parse(JSON.stringify(filled))), after);
  const typed = { ...filled, exercises: [{ ...filled.exercises[0], sets: [{ ...set, reps: "30" }, filled.exercises[0].sets[1]] }] };
  assert.notEqual(fillPrint(typed), after, "a set typed");
  assert.notEqual(fillPrint({ ...filled, exercises: [...filled.exercises, filled.exercises[0]] }), after, "an exercise added");
  assert.notEqual(fillPrint({ ...filled, minutes: 45 }), after, "minutes");
  assert.notEqual(fillPrint({ ...filled, effort: "hard" }), after, "effort");
  assert.notEqual(fillPrint({ ...filled, kind: "other" }), after, "kind");
  assert.notEqual(fillPrint({ ...filled, routineId: "r1" }), after, "another routine");
});
