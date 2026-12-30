import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
const { withEntry } = require("./outbox") as typeof import("./outbox");
const p = require("./pendingDay") as typeof import("./pendingDay");
const { entryFromDraft } = require("./food/draft") as typeof import("./food/draft");
type OutboxItem = import("./outbox").OutboxItem;
type OutboxEntry = import("./outbox").OutboxEntry;
type DayReply = import("@snack-n-sweat/types").DayReply;

const Z = "Asia/Kolkata";
const item = (kcal: number) => ({ name: "paneer tikka", foodId: null, source: "guess" as const, qty: 1, unit: "plate", grams: 200, kcal });
const meal = (clientId: string, eatenAt: string, kcal = 549): OutboxEntry => ({ kind: "meal", body: { clientId, eatenAt, slot: "dinner", parser: "rules", text: null, items: [item(kcal)] } });
const queue = (...entries: OutboxEntry[]): OutboxItem[] => entries.reduce<OutboxItem[]>((all, e, i) => withEntry(all, e, `k${i}`, i)!, []);

const day = (over: Partial<DayReply> = {}): DayReply => ({
  date: "2026-12-29",
  kcal: { eaten: 1051, target: 2000 },
  burned: { kcal: 0, workouts: 0 },
  meals: [],
  workouts: { today: 0, week: 2, goal: 4 },
  weight: { latestG: 71600, day: "2026-12-28", change30dG: -400 },
  water: { glasses: 5, goal: 8 },
  streakDays: 6,
  ...over,
});

test("a waiting meal adds its kcal to the ring and says so (ruling Q15)", () => {
  // 21:15 IST on 29 Dec, and one from the day before that shouldn't count today.
  const items = queue(meal("m-today-abc", "2026-12-29T15:15:00.000Z"), meal("m-yday-abcd", "2026-12-28T15:15:00.000Z", 300));
  const q = p.withQueued(day(), [], items, Z);
  assert.equal(q.eaten, 1600);
  assert.equal(q.waitingInRing, 1);
  assert.equal(p.ringNote(q.waitingInRing), "Includes 1 entry waiting to sync");
  assert.equal(p.ringNote(2), "Includes 2 entries waiting to sync");
  assert.equal(q.pendingMeals[0]._id, "pending:m-today-abc");
  assert.ok(p.isPending(q.pendingMeals[0]));
});

test("the day is cut in the account's zone, as the server will cut it", () => {
  // 20:00 UTC on 28 Dec is 01:30 on 29 Dec in Kolkata.
  const items = queue(meal("m-late-abcd", "2026-12-28T20:00:00.000Z"));
  assert.equal(p.pendingMeals(items, Z)[0].day, "2026-12-29");
  assert.equal(p.pendingMeals(items, "UTC")[0].day, "2026-12-28");
});

test("a meal the server already lists is not counted twice, and a failed one not at all", () => {
  const items = queue(meal("m-sent-abcd", "2026-12-29T15:15:00.000Z"), meal("m-bad-abcde", "2026-12-29T15:15:00.000Z"));
  items[1] = { ...items[1], status: "failed", error: "A day can have up to 50 meals" };
  const served = { _id: "s1", clientId: "m-sent-abcd", kcal: 549 } as DayReply["meals"][number];
  const q = p.withQueued(day({ meals: [served], kcal: { eaten: 1600, target: 2000 } }), [], items, Z);
  assert.deepEqual([q.eaten, q.waitingInRing], [1600, 0]);
  assert.equal(p.failedItems(items).length, 1);
  assert.equal(p.failedLine(1), "1 entry didn't sync");
});

test("queued water and weight show in place of the server's; workouts count this week", () => {
  const items = queue(
    { kind: "water", day: "2026-12-29", body: { glasses: 6 } },
    { kind: "weight", day: "2026-12-29", body: { weightG: 71400 } },
    { kind: "workout", body: { clientId: "w-today-abc", at: "2026-12-29T13:00:00.000Z", kind: "run", minutes: 30, effort: "easy" } },
    // Monday 28 Dec is this week; Sunday 27 Dec is last week's.
    { kind: "workout", body: { clientId: "w-mon-abcde", at: "2026-12-28T13:00:00.000Z", kind: "walk", minutes: 30, effort: "easy" } },
    { kind: "workout", body: { clientId: "w-sun-abcde", at: "2026-12-27T13:00:00.000Z", kind: "walk", minutes: 30, effort: "easy" } },
  );
  const q = p.withQueued(day(), [], items, Z);
  assert.equal(q.waterGlasses, 6);
  // The 30-day change keeps its earlier entry (72,000 g): 71,400 − 72,000.
  assert.deepEqual(q.weight, { latestG: 71400, day: "2026-12-29", change30dG: -600 });
  assert.equal(q.week, 4);
  assert.deepEqual(q.pendingWorkouts.map((w) => [w._id, w.kcalBurned]), [["pending:w-today-abc", null]]);
  // An older queued weight doesn't hide a newer one on the server.
  const older = p.withQueued(day(), [], queue({ kind: "weight", day: "2026-12-20", body: { weightG: 73000 } }), Z);
  assert.equal(older.weight.latestG, 71600);
});

test("the didn't-sync sheet names each entry, and masks the figures in privacy mode", () => {
  const items = queue(
    { kind: "meal", body: { clientId: "m-snack-abc", eatenAt: "2026-12-26T11:00:00.000Z", slot: "snack", parser: "rules", text: null, items: [{ ...item(260), name: "samosa" }, { ...item(90), name: "filter coffee" }] } },
    { kind: "weight", day: "2026-12-26", body: { weightG: 71900 } },
    { kind: "water", day: "2026-12-26", body: { glasses: 1 } },
    { kind: "workout", body: { clientId: "w-bad-abcde", at: "2026-12-26T13:00:00.000Z", kind: "sport", sport: "badminton", minutes: 45, effort: "moderate" } },
  );
  assert.deepEqual(p.entryLines(items[0], Z, false), { title: "Snack · 4:30 pm, 26 Dec", line: "Samosa, filter coffee" });
  assert.deepEqual(p.entryLines(items[1], Z, false), { title: "Weight · 26 Dec", line: "71.9 kg" });
  assert.equal(p.entryLines(items[1], Z, true).line, "•• kg");
  assert.equal(p.entryLines(items[2], Z, false).line, "1 glass");
  assert.equal(p.entryLines(items[2], Z, true).line, "• glasses");
  assert.deepEqual(p.entryLines(items[3], Z, false), { title: "Badminton · 6:30 pm, 26 Dec", line: "45 min · moderate" });
});

test("sign-out and sync lines", () => {
  assert.equal(p.signOutLine(2), "2 entries haven't synced yet. They stay on this phone and sync when you sign in again.");
  assert.equal(p.signOutLine(1), "1 entry hasn't synced yet. It stays on this phone and syncs when you sign in again.");
  assert.equal(p.syncedLine(3), "Synced 3 entries");
});

test("a meal left as a draft by 0.1.x becomes one queued meal with its clientId; anything else is dropped", () => {
  const draft = { clientId: "draft-abcdefg", text: "poha", slot: "breakfast" as const, eatenAt: "2026-12-29T03:00:00.000Z", parser: "rules" as const, items: [{ ...item(300), key: "k1" }] };
  const entry = entryFromDraft(draft);
  assert.equal(entry?.kind, "meal");
  assert.equal(entry?.body.clientId, "draft-abcdefg");
  assert.deepEqual(entry?.body.items, [item(300)]);
  assert.equal(entryFromDraft({ ...draft, mealId: "abc" }), null, "an edit never queues");
  assert.equal(entryFromDraft({ ...draft, items: [] }), null);
  assert.equal(entryFromDraft({ ...draft, items: [{ ...item(300), key: "k1", unmatched: true }] }), null);
  assert.equal(entryFromDraft(null), null);
});

test("a queued workout's row reads its exercises from the queued body, a new own exercise included", () => {
  const exercises = [
    { key: "push_up", name: "Push-ups", measure: "reps" as const, bodyweight: true, sets: [{ reps: 20 }, { reps: 15 }] },
    { key: "m:archer0001", name: "Archer push-up", measure: "reps" as const, bodyweight: true, sets: [{ reps: 6 }] },
  ];
  const items = queue(
    { kind: "workout", body: { clientId: "w-gym-abcde", at: "2026-12-29T13:00:00.000Z", kind: "gym", minutes: 20, effort: "moderate", exercises } },
    { kind: "workout", body: { clientId: "w-walk-abcd", at: "2026-12-29T03:00:00.000Z", kind: "walk", minutes: 30, effort: "easy" } },
  );
  const [gym, walk] = p.pendingWorkouts(items, Z);
  assert.deepEqual(gym.exercises, exercises);
  assert.deepEqual(walk.exercises, [], "a workout with none queues as before");
  assert.equal(p.entryLines(items[0], Z, false).line, "20 min · moderate · 2 exercises");
  assert.equal(p.entryLines(items[1], Z, false).line, "30 min · easy");
});

test("own exercises waiting in queued workouts are offered under Your exercises with their key, so a second offline workout doesn't make another (SNW-143)", () => {
  const { ownNameProblem, searchExercises } = require("./workout/exercises") as typeof import("./workout/exercises");
  const own = (key: string, name: string, reps = 12) => ({ key, name, measure: "reps" as const, bodyweight: true, sets: [{ reps }] });
  const mine = [{ key: "m:served0001", name: "Wide push", measure: "reps" as const, bodyweight: true, updatedAt: "2026-12-20T10:00:00.000Z" }];
  const items = queue(
    { kind: "workout", body: { clientId: "w-gym1-abcd", at: "2026-12-31T08:00:00.000Z", kind: "gym", minutes: 30, effort: "moderate", exercises: [own("push_up", "Push-ups"), own("m:w1pecn9is6", "archer push-up")] } },
    { kind: "workout", body: { clientId: "w-gym2-abcd", at: "2026-12-31T09:00:00.000Z", kind: "gym", minutes: 30, effort: "moderate", exercises: [own("m:w1pecn9is6", "archer push-up", 10), own("m:clash00001", "wide push")] } },
    { kind: "workout", body: { clientId: "w-gym3-abcd", at: "2026-12-31T10:00:00.000Z", kind: "gym", minutes: 30, effort: "moderate", exercises: [own("m:failed0001", "Pike push-up")] } },
  );
  items[2] = { ...items[2], status: "failed" };
  const list = p.withQueuedOwn(mine, items);
  assert.deepEqual(list.map((m) => [m.key, m.name]), [["m:served0001", "Wide push"], ["m:w1pecn9is6", "archer push-up"], ["m:failed0001", "Pike push-up"]]);
  assert.equal(list[1].measure, "reps");
  assert.equal(list[1].bodyweight, true);
  assert.equal(ownNameProblem("Archer push-up", null, list), "You have “Archer push-up” already", "Create isn't offered again");
  assert.deepEqual(searchExercises("archer", null, list).map((r) => [r.key, r.own]), [["m:w1pecn9is6", true]]);
  assert.deepEqual(p.withQueuedOwn(mine, []), mine);
});

test("the entry's week line counts as Today's tile: a workout in its undo window out, queued ones this week in (SNW-140)", () => {
  const served = (id: string) => ({ _id: id, day: "2026-12-29", at: "2026-12-29T03:00:00.000Z", kind: "walk", sport: null, minutes: 30, effort: "easy", note: null, activityCode: "17200", met10: 35, weightGUsed: 70000, weightDayUsed: "2026-12-20", kcalBurned: 120, clientId: `c-${id}`, exercises: [], createdAt: "2026-12-29T03:00:00.000Z", updatedAt: "2026-12-29T03:00:00.000Z" }) as import("@snack-n-sweat/types").Workout;
  const items = queue(
    { kind: "workout", body: { clientId: "w-q1-abcdef", at: "2026-12-29T13:00:00.000Z", kind: "run", minutes: 30, effort: "easy" } },
    { kind: "workout", body: { clientId: "w-q2-abcdef", at: "2026-12-28T13:00:00.000Z", kind: "walk", minutes: 30, effort: "easy" } },
    { kind: "workout", body: { clientId: "w-q3-abcdef", at: "2026-12-27T13:00:00.000Z", kind: "walk", minutes: 30, effort: "easy" } },
  );
  const d = day({ workouts: { today: 2, week: 5, goal: 4 } });
  assert.equal(p.weekShown(d, [served("a"), served("b")], new Set(["workout:b"]), items, Z), 6);
  assert.equal(p.weekShown(d, [served("a"), served("b")], new Set(), [], Z), 5);
});
