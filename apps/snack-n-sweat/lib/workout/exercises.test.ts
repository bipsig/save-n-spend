import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR, fake } from "../../test/node";
import type { ExerciseStat, ExerciseTable, MyExercise } from "@snack-n-sweat/types";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });
const x = require("./exercises") as typeof import("./exercises");
const { bestOf, volumeOf } = require("./exerciseMath") as typeof import("./exerciseMath");

const api = (...parts: string[]) => readFileSync(join(ROOT_DIR, "..", "snw-api", "src", ...parts), "utf8");
const library: ExerciseTable = JSON.parse(api("data", "exercises.v1.json"));
const mine: MyExercise[] = [{ key: "m:towelrow01", name: "Towel rows", measure: "reps", bodyweight: true, updatedAt: "2026-12-01T00:00:00.000Z" }];
const stat = (over: Partial<ExerciseStat>): ExerciseStat => ({
  key: "bench_press", name: "Bench press", measure: "weight", bodyweight: false, sessions: 3, firstDay: "2026-12-01", lastDay: "2026-12-28",
  lastSets: [{ reps: 12, weightG: 40000 }, { reps: 10, weightG: 45000 }, { reps: 8, weightG: 47500 }], best: { reps: 8, weightG: 50000 }, bestDay: "2026-12-21", ...over,
});
const bench = { key: "bench_press", name: "Bench press", measure: "weight" as const, bodyweight: false };

test("the app's bestOf and volumeOf pass the server's shared cases, and the copy is verbatim", () => {
  const { cases } = JSON.parse(api("services", "exercises.cases.json"));
  assert.ok(cases.length >= 10);
  for (const c of cases) {
    assert.deepEqual(bestOf(c.measure, c.sets), c.best, c.name);
    assert.equal(volumeOf(c.measure, c.sets), c.volume, c.name);
  }
  const body = (s: string) => s.slice(s.indexOf("const counted"));
  assert.equal(body(readFileSync(join(ROOT_DIR, "lib", "workout", "exerciseMath.ts"), "utf8")), body(api("services", "exerciseMath.ts")));
});

test("the caps and messages are snw-api's", () => {
  const constants = api("constants.ts");
  for (const [name, value] of Object.entries(x.EXERCISE_CAPS)) {
    const server = name === "addedWeightG" ? "addedWeightG" : name;
    assert.match(constants, new RegExp(`${server}: ${value.toLocaleString("en-US").replace(/,/g, "_")},`), name);
  }
  const messages = api("utils", "messages.ts");
  for (const m of [x.MESSAGES.reps, x.MESSAGES.weight, x.MESSAGES.addedWeight, x.MESSAGES.seconds]) assert.ok(messages.includes(`"${m}"`), m);
});

test("a time is typed as m:ss, h:mm:ss or seconds", () => {
  assert.equal(x.parseClock("1:05"), 65);
  assert.equal(x.parseClock("0:45"), 45);
  assert.equal(x.parseClock("65"), 65);
  assert.equal(x.parseClock(" 12:00 "), 720);
  assert.equal(x.parseClock("1:02:30"), 3750);
  assert.equal(x.parseClock("1.05"), 65, "a dot on the pad reads as the colon");
  assert.equal(x.parseClock("1:5"), null, "seconds take two digits");
  assert.equal(x.parseClock("1:75"), null);
  assert.equal(x.parseClock("1:"), null);
  assert.equal(x.parseClock("abc"), null);
  assert.equal(x.parseClock(""), null);
});

test("kg are rounded to the nearest 10 g", () => {
  assert.equal(x.kgToGrams("40"), 40000);
  assert.equal(x.kgToGrams("12.5"), 12500);
  assert.equal(x.kgToGrams("12,5"), 12500);
  assert.equal(x.kgToGrams("47.25"), 47250);
  assert.equal(x.kgToGrams("40.004"), 40000);
  assert.equal(x.kgToGrams("40.006"), 40010);
  assert.equal(x.kgToGrams("0"), 0);
  assert.equal(x.kgToGrams("12."), 12000);
  assert.equal(x.kgToGrams("1.2.5"), null);
  assert.equal(x.kgToGrams("1000"), null);
  assert.equal(x.kgToGrams("-5"), null);
});

test("a set becomes the stored set of its measure, or says what is wrong", () => {
  const s = (over: Partial<import("./exercises").DraftSet>) => ({ ...x.blankSet(), ...over });
  assert.deepEqual(x.setBody("weight", s({ kg: "50", reps: "8" })), { set: { reps: 8, weightG: 50000 } });
  assert.deepEqual(x.setBody("weight", s({ kg: "0", reps: "15" })), { set: { reps: 15, weightG: 0 } }, "the bar at 0 kg");
  assert.deepEqual(x.setBody("reps", s({ reps: "12", added: "10" })), { set: { reps: 12, weightG: 10000 } });
  assert.deepEqual(x.setBody("reps", s({ reps: "12", added: "0" })), { set: { reps: 12 } }, "0 kg added is none");
  assert.deepEqual(x.setBody("time", s({ time: "1:05" })), { set: { seconds: 65 } });
  assert.deepEqual(x.setBody("weight", s({ reps: "8" })), { problem: "add its weight" });
  assert.deepEqual(x.setBody("reps", s({})), { problem: "add its reps" });
  assert.deepEqual(x.setBody("reps", s({ reps: "1001" })), { problem: "Reps can be from 1 to 1,000" });
  assert.deepEqual(x.setBody("reps", s({ reps: "0" })), { problem: "Reps can be from 1 to 1,000" });
  assert.deepEqual(x.setBody("weight", s({ kg: "500.01", reps: "1" })), { problem: "Weight can be up to 500 kg" });
  assert.deepEqual(x.setBody("weight", s({ kg: "500", reps: "1" })), { set: { reps: 1, weightG: 500000 } });
  assert.deepEqual(x.setBody("reps", s({ reps: "5", added: "301" })), { problem: "Added weight can be up to 300 kg" });
  assert.deepEqual(x.setBody("time", s({ time: "2:00:01" })), { problem: "A set can be up to 2 hours" });
  assert.deepEqual(x.setBody("time", s({ time: "2:00:00" })), { set: { seconds: 7200 } });
});

test("the caps and an empty exercise stop the save with a plain line", () => {
  const ex = (sets: number, name = "Push-ups") => ({ key: "push_up", name, measure: "reps" as const, bodyweight: true, showAdded: false, sets: Array.from({ length: sets }, () => ({ ...x.blankSet(), reps: "10" })) });
  assert.equal(x.exercisesProblem([ex(3)]), null);
  assert.equal(x.exercisesProblem([ex(0)]), "Add a set to Push-ups, or remove it");
  assert.equal(x.exercisesProblem([ex(21)]), "An exercise can have up to 20 sets");
  assert.equal(x.exercisesProblem(Array.from({ length: 21 }, () => ex(1))), "A workout can have up to 20 exercises");
  assert.equal(x.exercisesProblem(Array.from({ length: 6 }, () => ex(17))), "A workout can have up to 100 sets");
  assert.equal(x.exercisesProblem(Array.from({ length: 5 }, () => ex(20))), null, "100 sets is the cap, not over it");
  const blank = ex(2);
  blank.sets[1].reps = "";
  assert.equal(x.exercisesProblem([blank]), "Push-ups, set 2: add its reps");
});

test("Add set copies the row above; the first set is empty", () => {
  const one = [{ reps: "12", kg: "40", time: "", added: "" }];
  const two = x.withSetAdded(one);
  assert.deepEqual(two, [one[0], { reps: "12", kg: "40", time: "", added: "" }]);
  assert.notEqual(two[1], one[0], "a copy, so typing in it leaves the row above alone");
  assert.deepEqual(x.withSetAdded([]), [x.blankSet()]);
});

test("a picked exercise is filled with last time's sets over the routine's, else one empty set", () => {
  const stats = [stat({})];
  const routine = { name: "Push day", sets: [{ reps: 10, weightG: 30000 }] };
  const last = x.prefilled(bench, stats, routine);
  assert.deepEqual(last.sets.map((s) => [s.kg, s.reps]), [["40", "12"], ["45", "10"], ["47.5", "8"]]);
  assert.equal(last.fromRoutine, undefined);
  const fromRoutine = x.prefilled({ ...bench, key: "incline_bench_press", name: "Incline bench press" }, stats, routine);
  assert.deepEqual(fromRoutine.sets.map((s) => [s.kg, s.reps]), [["30", "10"]]);
  assert.equal(fromRoutine.fromRoutine, "Push day");
  const fresh = x.prefilled({ ...bench, key: "pec_deck", name: "Pec deck" }, stats);
  assert.deepEqual(fresh.sets, [x.blankSet()]);
  // Last time in another measure (an own key made again) doesn't count.
  assert.deepEqual(x.prefilled({ ...bench, measure: "reps" }, stats).sets, [x.blankSet()]);
  // A routine: each exercise from last time when there is one.
  const list = x.fromRoutine({ name: "Push day", exercises: [{ ...bench, sets: [{ reps: 5, weightG: 20000 }] }, { key: "plank", name: "Plank", measure: "time", bodyweight: true, sets: [{ seconds: 60 }] }] }, { library, mine, stats });
  assert.deepEqual(list.map((e) => e.sets.map((s) => s.kg || s.time)), [["40", "45", "47.5"], ["1:00"]]);
  assert.deepEqual(list.map((e) => e.fromRoutine), [undefined, "Push day"]);
});

test("added weight shows its column, and a saved workout comes back as it was saved", () => {
  const back = x.fromSaved([{ key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, sets: [{ reps: 15 }, { reps: 12, weightG: 10000 }] }, { key: "db_bench_press", name: "Dumbbell bench press", measure: "weight", bodyweight: false, sets: [{ reps: 10, weightG: 12500 }] }], { library, mine });
  assert.deepEqual(back.map((e) => [e.showAdded, e.each ?? false]), [[true, false], [false, true]]);
  assert.deepEqual(back[0].sets.map((s) => [s.reps, s.added]), [["15", ""], ["12", "10"]]);
  assert.deepEqual(x.savedSets(back[0]), [{ reps: 15 }, { reps: 12, weightG: 10000 }]);
});

test("search finds names and aliases, spaces or not: dand, lat pull down", () => {
  const dand = x.searchExercises("dand", library, mine);
  assert.equal(dand[0].key, "hindu_push_up");
  assert.equal(dand[0].alias, "dand");
  assert.equal(x.searchExercises("lat pull down", library, mine)[0].key, "lat_pulldown");
  assert.equal(x.searchExercises("latpulldown", library, mine)[0].key, "lat_pulldown");
  assert.equal(x.searchExercises("baithak", library, mine)[0].key, "hindu_squat");
  const pu = x.searchExercises("pu", library, mine).map((r) => r.key);
  assert.equal(pu[0], "push_up", "a name that starts with it first, in list order");
  assert.ok(pu.includes("pull_up"));
  assert.equal(x.searchExercises("PUSH-UPS", library, mine)[0].alias, undefined, "matched by name, no alias shown");
  assert.deepEqual(x.searchExercises("towel", library, mine).map((r) => [r.key, r.own]), [["m:towelrow01", true]]);
  assert.deepEqual(x.searchExercises("  ", library, mine), []);
  assert.deepEqual(x.searchExercises("archer push", library, mine).filter((r) => r.name.toLowerCase().includes("archer")), []);
});

test("a new own name can't be a list name or alias, or one of yours", () => {
  assert.equal(x.ownNameProblem("Archer push-up", library, mine), null);
  assert.equal(x.ownNameProblem("dand", library, mine), "“Hindu push-ups” is in the list already");
  assert.equal(x.ownNameProblem("push ups", library, mine), "“Push-ups” is in the list already");
  assert.equal(x.ownNameProblem("TOWEL ROWS", library, mine), "You have “TOWEL ROWS” already");
  assert.equal(x.ownNameProblem(" ", library, mine), "Name is required");
  assert.equal(x.ownNameProblem("x".repeat(41), library, mine), "A name can be at most 40 characters");
  assert.match(x.newOwnKey(), /^m:[a-z0-9]{10}$/);
  assert.equal(x.newOwnKey(() => 0.9999), "m:9999999999");
});

test("the queued body carries a new own exercise with its name, measure and bodyweight", () => {
  const own = { key: "m:archer0001", name: "Archer push-up", measure: "reps" as const, bodyweight: true, isNew: true, showAdded: false, sets: [{ ...x.blankSet(), reps: "6" }] };
  assert.deepEqual(x.exerciseBody(own), { key: "m:archer0001", name: "Archer push-up", measure: "reps", bodyweight: true, sets: [{ reps: 6 }] });
  assert.deepEqual(x.exercisesOfBody([x.exerciseBody(own)]), [{ key: "m:archer0001", name: "Archer push-up", measure: "reps", bodyweight: true, sets: [{ reps: 6 }] }]);
  assert.deepEqual(x.exercisesOfBody([{ key: "push_up", measure: "reps", sets: [{ reps: 3 }] }]), [{ key: "push_up", name: "Exercise", measure: "reps", bodyweight: false, sets: [{ reps: 3 }] }], "a body from before names");
  assert.deepEqual(x.exercisesOfBody(undefined), []);
});

test("the Last time line, masked in privacy mode; a routine's sets say where they came from", () => {
  const stats = [stat({}), stat({ key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, lastSets: [{ reps: 18 }, { reps: 12, weightG: 10000 }], best: { reps: 25 } }), stat({ key: "plank", measure: "time", lastSets: [{ seconds: 60 }, { seconds: 45 }] })];
  assert.equal(x.lastTimeLine({ key: "bench_press", measure: "weight" }, stats, false), "Last time · Mon 28 Dec: 40 × 12 · 45 × 10 · 47.5 × 8");
  assert.equal(x.lastTimeLine({ key: "bench_press", measure: "weight" }, stats, true), "Last time · Mon 28 Dec: •• × •• · •• × •• · •• × ••");
  assert.equal(x.lastTimeLine({ key: "push_up", measure: "reps" }, stats, false), "Last time · Mon 28 Dec: 18 · 12 (+10 kg)", "the added weight can't read as a third set (SNW-158)");
  assert.equal(x.lastTimeLine({ key: "push_up", measure: "reps" }, stats, true), "Last time · Mon 28 Dec: •• · •• (+•• kg)");
  assert.equal(x.lastTimeLine({ key: "plank", measure: "time" }, stats, false), "Last time · Mon 28 Dec: 1:00 · 0:45");
  assert.equal(x.lastTimeLine({ key: "pec_deck", measure: "weight" }, stats, false), null);
  const routines = [{ name: "Push day", exercises: [{ key: "pec_deck", name: "Pec deck", measure: "weight" as const, bodyweight: false, sets: [{ reps: 10, weightG: 30000 }] }] }];
  assert.equal(x.lastTimeLine({ key: "pec_deck", measure: "weight", fromRoutine: "Push day" }, stats, false, routines), "From Push day: 30 × 10");
  assert.equal(x.lastTimeLine({ key: "pec_deck", measure: "weight", fromRoutine: "Push day" }, stats, true, routines), "From Push day: •• × ••");
});

test("Best yet only when a set beats the stored best, by the server's rule", () => {
  const stats = [stat({})];
  const typed = (kg: string, reps: string) => ({ ...bench, sets: [{ ...x.blankSet(), kg, reps }] });
  assert.equal(x.isBestYet(typed("52.5", "5"), stats), true);
  assert.equal(x.isBestYet(typed("50", "9"), stats), true, "same weight, more reps");
  assert.equal(x.isBestYet(typed("50", "8"), stats), false, "a tie isn't a new best");
  assert.equal(x.isBestYet(typed("45", "12"), stats), false);
  assert.equal(x.isBestYet({ ...bench, key: "pec_deck", sets: [{ ...x.blankSet(), kg: "90", reps: "1" }] }, stats), false, "no best to beat");
  const pushups = { key: "push_up", measure: "reps" as const, sets: [{ ...x.blankSet(), reps: "40", added: "10" }] };
  assert.equal(x.isBestYet(pushups, [stat({ key: "push_up", measure: "reps", best: { reps: 25 } })]), false, "added weight is never a best");
});

test("VoiceOver labels on every set field, and the Next order", () => {
  assert.equal(x.fieldLabel(2, "kg"), "Set 2, weight, kilograms");
  assert.equal(x.fieldLabel(2, "kg", true), "Set 2, weight, kilograms each");
  assert.equal(x.fieldLabel(2, "reps"), "Set 2, reps");
  assert.equal(x.fieldLabel(1, "time"), "Set 1, time, minutes and seconds");
  assert.equal(x.fieldLabel(3, "added"), "Set 3, added weight, kilograms");
  assert.deepEqual(x.fieldsOf({ measure: "weight", showAdded: false }), ["kg", "reps"]);
  assert.deepEqual(x.fieldsOf({ measure: "reps", showAdded: true }), ["reps", "added"]);
  assert.deepEqual(x.fieldsOf({ measure: "time", showAdded: false }), ["time"]);
  assert.equal(x.cardHeading({ name: "Bench press", sets: [x.blankSet(), x.blankSet(), x.blankSet()] }), "Bench press, 3 sets");
  assert.equal(x.measureLine({ measure: "weight", bodyweight: false, each: true, perSide: true }), "Weight · kg each · per side");
  assert.equal(x.measureLine({ measure: "reps", bodyweight: true }), "Reps · bodyweight");
  assert.equal(x.measureLine({ measure: "time", bodyweight: false }), "Time · equipment");
  assert.equal(x.exercisesWord(1), "1 exercise");
  assert.equal(x.exercisesWord(6), "6 exercises");
});

test("the exercise copy states what was logged: no praise, no advice, no exclamation", () => {
  const files = ["lib/workout/exercises.ts", "lib/workout/draft.ts", "lib/workout/routines.ts", "components/workout/ExerciseCard.tsx", "components/workout/ExercisePicker.tsx", "components/workout/SetField.tsx", "lib/help.ts", "data/releaseNotes.ts", "app/(app)/workout-entry.tsx", "app/(app)/routines.tsx"];
  const ADVICE = /\b(you should|try to|aim for|next time add|progressive overload|push yourself|personal record|PR\b|crushed|beast|rest more|go heavier)\b/i;
  for (const f of files) {
    const text = readFileSync(join(ROOT_DIR, f), "utf8");
    const strings = text.match(/(['"`])(?:(?!\1).)*\1/g) ?? [];
    for (const s of strings) {
      assert.doesNotMatch(s, ADVICE, `${f}: ${s}`);
      assert.doesNotMatch(s, /[A-Za-z]!['"`]?$/, `${f}: ${s}`);
    }
  }
});
