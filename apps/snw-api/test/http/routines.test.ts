import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { styleProblems } from "../../src/utils/messages";
import { addDays, dayKeyInZone } from "../../src/utils/timezone";

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);
const cid = () => `x-${randomBytes(6).toString("hex")}`;
const ownKey = () => `m:${randomBytes(8).toString("hex").slice(0, 10)}`;
let dayN = 0;
/** A new day each call (from 1 Oct 2026), so the 20-a-day cap never gets in the way. */
const nextAt = () => new Date(Date.UTC(2026, 9, 1 + (dayN++ % 80), 12, 30)).toISOString();
const gym = (exercises: unknown, extra: Record<string, unknown> = {}) => ({ clientId: cid(), at: nextAt(), kind: "gym", minutes: 40, effort: "moderate", exercises, ...extra });

const pushUps = (reps = 15) => ({ key: "push_up", measure: "reps", sets: [{ reps }] });
const plank = { key: "plank", measure: "time", sets: [{ seconds: 60 }] };
const bench = (weightG = 50_000, reps = 8) => ({ key: "bench_press", measure: "weight", sets: [{ reps, weightG }] });

/** Each call with the per-user limits cleared first (a test sends more than 30 writes a minute). */
const send = async (u: TestUser, method: string, path: string, body?: unknown, headers?: Record<string, string>) => { resetUserLimits(u.id); return u.send(method, path, body, headers); };
const workout = async (u: TestUser, body: unknown) => {
    const r = await send(u, "POST", "/workouts", body);
    assert.equal(r.status, 201, r.text);
    return r.json.data.workout;
};
const routinesOf = async (u: TestUser) => (await send(u, "GET", "/routines")).json.data.items;
const usesOf = async (id: string) => (await api.db().collection("snw_routines").findOne({ _id: oid(id) }))?.uses;

describe("routines", () => {
    it("a routine from a workout copies its fields; given in full, its exercises resolve as a workout's", async () => {
        const u = await api.user("rt-copy");
        const key = ownKey();
        const w = await workout(u, gym([pushUps(20), bench(), { key, name: "Towel rows", measure: "reps", bodyweight: true, sets: [{ reps: 10 }, { reps: 8 }] }], { minutes: 55, effort: "hard" }));
        const r = await send(u, "POST", "/routines", { name: "Push day", fromWorkoutId: w._id });
        assert.equal(r.status, 201, r.text);
        const routine = r.json.data.routine;
        assert.match(routine._id, /^[a-f0-9]{24}$/);
        assert.deepEqual({ ...routine, _id: undefined }, { _id: undefined, name: "Push day", kind: "gym", sport: null, minutes: 55, effort: "hard", exercises: w.exercises, uses: 0, lastUsedAt: null });
        assert.deepEqual(await routinesOf(u), [routine]);

        // Given in full: the list's names, minutes and effort may be left out.
        const given = await send(u, "POST", "/routines", { name: "Core", kind: "yoga", exercises: [{ ...plank, name: "Not this" }] });
        assert.equal(given.status, 201, given.text);
        assert.deepEqual([given.json.data.routine.minutes, given.json.data.routine.effort, given.json.data.routine.exercises[0].name], [null, null, "Plank"]);
        const sport = await send(u, "POST", "/routines", { name: "Nets", kind: "sport", sport: "cricket", minutes: 60, effort: "moderate", exercises: [pushUps()] });
        assert.equal(sport.json.data.routine.sport, "cricket");
        // A new own exercise in a given routine is made with it, as a workout makes one.
        const newKey = ownKey();
        const withNew = await send(u, "POST", "/routines", { name: "Home", kind: "gym", exercises: [{ key: newKey, name: "Door pull", measure: "reps", bodyweight: true, sets: [{ reps: 5 }] }] });
        assert.equal(withNew.status, 201, withNew.text);
        assert.ok((await send(u, "GET", "/my-exercises")).json.data.items.some((e: { key: string }) => e.key === newKey));

        const plain = await workout(u, { clientId: cid(), at: nextAt(), kind: "walk", minutes: 30, effort: "easy" });
        const other = await api.user("rt-copy-other");
        const theirs = await workout(other, gym([pushUps()]));
        const cases: [unknown, number, string, string][] = [
            [{ name: "Walk", fromWorkoutId: plain._id }, 400, "Add an exercise to save a routine", "fromWorkoutId"],
            [{ name: "Theirs", fromWorkoutId: theirs._id }, 400, "The workout isn't one of your workouts any more. Pick another", "fromWorkoutId"],
            [{ name: "Both", fromWorkoutId: w._id, kind: "gym" }, 400, "This request had something the server didn't expect. Please update the app", "kind"],
            [{ name: "No kind", exercises: [pushUps()] }, 400, "Kind of workout is required", "kind"],
            [{ name: "Empty", kind: "gym", exercises: [] }, 400, "Add an exercise to save a routine", "exercises"],
            [{ name: "No list", kind: "gym" }, 400, "Add an exercise to save a routine", "exercises"],
            [{ name: "x".repeat(41), fromWorkoutId: w._id }, 400, "A name can be at most 40 characters", "name"],
            [{ name: "  ", fromWorkoutId: w._id }, 400, "Name is required", "name"],
            [{ fromWorkoutId: w._id }, 400, "Name is required", "name"],
            [{ name: "Cricket", kind: "sport", exercises: [pushUps()] }, 400, "Pick the sport", "sport"],
            [{ name: "Gym sport", kind: "gym", sport: "cricket", exercises: [pushUps()] }, 400, "A sport goes only with the Sport kind", "sport"],
            [{ name: "Twice", kind: "gym", exercises: [pushUps(), pushUps()] }, 400, "That exercise is in this workout already. Add sets to that one", "exercises.1.key"],
            [{ name: "Unknown", kind: "gym", exercises: [{ key: "no_such_move", measure: "reps", sets: [{ reps: 1 }] }] }, 400, "We don't know that exercise", "exercises.0.key"],
            [{ name: "Recount", kind: "gym", exercises: [{ key: "push_up", measure: "time", sets: [{ seconds: 5 }] }] }, 400, '"Push-ups" is counted in reps', "exercises.0.measure"],
            [{ name: "Extra", kind: "gym", exercises: [pushUps()], uses: 5 }, 400, "This request had something the server didn't expect. Please update the app", ""],
        ];
        for (const [body, status, message, path] of cases) {
            const res = await send(u, "POST", "/routines", body);
            assert.deepEqual([res.status, res.json.message], [status, message], `${JSON.stringify(body).slice(0, 100)} → ${res.text.slice(0, 200)}`);
            assert.equal(res.json.issues?.[0]?.path, path, JSON.stringify(body).slice(0, 100));
            if (!message.startsWith('"')) assert.deepEqual(styleProblems(message), [], message);
        }
        assert.equal((await routinesOf(u)).length, 4, "no refused body saved a routine");
        assert.equal((await api.send("GET", "/routines")).status, 401);
    });

    it("caps routines at 20", async () => {
        const u = await api.user("rt-cap");
        await api.db().collection("snw_routines").insertMany(Array.from({ length: 19 }, (_, i) => ({ userId: oid(u.id), name: `Seed ${i}`, kind: "gym", sport: null, minutes: null, effort: null, exercises: [{ key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, sets: [{ reps: 1 }] }], uses: 0, lastUsedAt: null, createdAt: new Date(), updatedAt: new Date() })));
        const at20 = await send(u, "POST", "/routines", { name: "Number 20", kind: "gym", exercises: [pushUps()] });
        assert.equal(at20.status, 201, at20.text);
        const over = await send(u, "POST", "/routines", { name: "Number 21", kind: "gym", exercises: [pushUps()] });
        assert.deepEqual([over.status, over.json.code, over.json.message], [409, "limit_reached", "You have 20 routines. Delete one to save another"]);
        const w = await workout(u, gym([pushUps()]));
        assert.equal((await send(u, "POST", "/routines", { name: "From one", fromWorkoutId: w._id })).status, 409);
        assert.equal(await api.db().collection("snw_routines").countDocuments({ userId: oid(u.id) }), 20);
        // Another user's 20 don't count toward yours.
        const other = await api.user("rt-cap-other");
        assert.equal((await send(other, "POST", "/routines", { name: "Mine", kind: "gym", exercises: [pushUps()] })).status, 201);
        // Deleting one frees its place.
        assert.equal((await send(u, "DELETE", `/routines/${at20.json.data.routine._id}`)).status, 204);
        assert.equal((await send(u, "POST", "/routines", { name: "Number 20 again", kind: "gym", exercises: [pushUps()] })).status, 201);
    });

    it("renames, replaces from a workout keeping its uses, and deletes; another user's is a 404", async () => {
        const u = await api.user("rt-patch");
        const w1 = await workout(u, gym([pushUps(20)]));
        const w2 = await workout(u, gym([bench(60_000), plank], { kind: "other", minutes: 25, effort: "easy" }));
        const id = (await send(u, "POST", "/routines", { name: "Push day", fromWorkoutId: w1._id })).json.data.routine._id;
        await workout(u, gym([pushUps()], { routineId: id }));

        const renamed = await send(u, "PATCH", `/routines/${id}`, { name: " Push A " });
        assert.equal(renamed.status, 200, renamed.text);
        assert.deepEqual([renamed.json.data.routine.name, renamed.json.data.routine.exercises, renamed.json.data.routine.uses], ["Push A", w1.exercises, 1]);
        const replaced = await send(u, "PATCH", `/routines/${id}`, { fromWorkoutId: w2._id });
        assert.deepEqual({ ...replaced.json.data.routine, _id: id, lastUsedAt: null }, { _id: id, name: "Push A", kind: "other", sport: null, minutes: 25, effort: "easy", exercises: w2.exercises, uses: 1, lastUsedAt: null });
        assert.ok(replaced.json.data.routine.lastUsedAt, "the last use stays");
        const both = await send(u, "PATCH", `/routines/${id}`, { name: "Mixed", fromWorkoutId: w1._id });
        assert.deepEqual([both.json.data.routine.name, both.json.data.routine.kind, both.json.data.routine.exercises], ["Mixed", "gym", w1.exercises]);
        assert.equal((await send(u, "PATCH", `/routines/${id}`, {})).json.data.routine.name, "Mixed", "an empty edit changes nothing");

        const plain = await workout(u, { clientId: cid(), at: nextAt(), kind: "walk", minutes: 30, effort: "easy" });
        assert.deepEqual([(await send(u, "PATCH", `/routines/${id}`, { fromWorkoutId: plain._id })).json.message], ["Add an exercise to save a routine"]);
        assert.equal((await send(u, "PATCH", `/routines/${id}`, { name: "" })).status, 400);
        assert.equal((await send(u, "PATCH", `/routines/${id}`, { kind: "gym" })).status, 400, "only name and fromWorkoutId");

        const other = await api.user("rt-patch-other");
        const theirWorkout = await workout(other, gym([plank]));
        const stranger = await send(other, "PATCH", `/routines/${id}`, { name: "Mine now" });
        assert.deepEqual([stranger.status, stranger.json.code, stranger.json.message], [404, "not_found", "That routine doesn't exist any more"]);
        assert.equal((await send(u, "PATCH", `/routines/${id}`, { fromWorkoutId: theirWorkout._id })).json.code, "invalid_reference", "another user's workout is never copied");
        assert.equal((await send(other, "DELETE", `/routines/${id}`)).status, 404);
        assert.equal((await send(u, "PATCH", "/routines/not-an-id", { name: "x" })).status, 404);
        assert.equal((await routinesOf(u))[0].name, "Mixed");

        assert.equal((await send(u, "DELETE", `/routines/${id}`)).status, 204);
        assert.equal((await send(u, "DELETE", `/routines/${id}`)).status, 404);
        assert.equal((await send(u, "PATCH", `/routines/${id}`, { name: "Gone" })).status, 404);
        assert.deepEqual(await routinesOf(u), []);
    });

    it("routineId on POST /workouts bumps uses and the last use; one that is gone or another user's saves the workout and bumps nothing", async () => {
        const a = await api.user("rt-use-a");
        const b = await api.user("rt-use-b");
        const first = (await send(a, "POST", "/routines", { name: "Pull day", kind: "gym", exercises: [pushUps()] })).json.data.routine;
        const second = (await send(a, "POST", "/routines", { name: "Legs", kind: "gym", exercises: [plank] })).json.data.routine;
        assert.deepEqual((await routinesOf(a)).map((r: { name: string }) => r.name), ["Legs", "Pull day"], "never used: newest first");

        const before = Date.now();
        const w = await workout(a, gym([pushUps()], { routineId: first._id }));
        assert.equal(w.exercises[0].key, "push_up");
        const used = (await routinesOf(a))[0];
        assert.deepEqual([used.name, used.uses], ["Pull day", 1], "used last comes first");
        assert.ok(Date.parse(used.lastUsedAt) >= before - 1000 && Date.parse(used.lastUsedAt) <= Date.now() + 1000);

        // Another user's routine: the workout is saved as if none was named, and the routine is untouched.
        const theirs = await workout(b, gym([pushUps()], { routineId: first._id }));
        assert.equal(theirs.exercises[0].key, "push_up");
        const stored = await api.db().collection("snw_workouts").findOne({ userId: oid(b.id) });
        assert.equal(stored?.routineId, undefined, "no routineId is stored");
        assert.equal(await usesOf(first._id), 1);
        // A routine that never existed, and one deleted since (a workout queued before it went): the same.
        await workout(a, gym([pushUps()], { routineId: new Types.ObjectId().toString() }));
        assert.equal((await send(a, "DELETE", `/routines/${second._id}`)).status, 204);
        await workout(a, gym([plank], { routineId: second._id }));
        assert.equal(await usesOf(first._id), 1);
        assert.equal(await api.db().collection("snw_routines").countDocuments({ userId: oid(a.id) }), 1, "the deleted one isn't brought back");
        assert.equal((await send(a, "POST", "/workouts", gym([plank], { routineId: "not-an-id" }))).status, 400, "a malformed id in the body is a 400");

        // A replay with the same key answers the stored reply and bumps nothing again.
        const body = gym([pushUps()], { routineId: first._id });
        const keyed = { "Idempotency-Key": `k${randomBytes(8).toString("hex")}` };
        assert.equal((await send(a, "POST", "/workouts", body, keyed)).status, 201);
        const replay = await send(a, "POST", "/workouts", body, keyed);
        assert.deepEqual([replay.status, replay.headers.get("idempotent-replayed")], [201, "true"]);
        assert.equal(await usesOf(first._id), 2);
        // The same clientId again (a retry without the key): 409, and the bump went with it.
        const again = await send(a, "POST", "/workouts", body);
        assert.deepEqual([again.status, again.json.code], [409, "duplicate"]);
        assert.equal(await usesOf(first._id), 2);
        // A refused workout (a new own exercise over the cap) rolls the bump back too.
        await api.db().collection("snw_myexercises").insertMany(Array.from({ length: 200 }, (_, i) => ({ userId: oid(a.id), key: `m:cap${String(i).padStart(7, "0")}`, name: `Cap ${i}`, nameKey: `cap ${i}`, measure: "reps", bodyweight: true })));
        const capped = await send(a, "POST", "/workouts", gym([{ key: ownKey(), name: "One more", measure: "reps", bodyweight: true, sets: [{ reps: 1 }] }], { routineId: first._id }));
        assert.deepEqual([capped.status, capped.json.code], [409, "limit_reached"]);
        assert.equal(await usesOf(first._id), 2);
        // An edit can't carry one: the phone sends it only when it starts a workout.
        assert.equal((await send(a, "PATCH", `/workouts/${w._id}`, { routineId: first._id })).status, 400);
        // A 0.2.0 phone's body has none, and bumps nothing.
        await workout(a, { clientId: cid(), at: nextAt(), kind: "gym", sport: null, minutes: 45, effort: "moderate" });
        assert.equal(await usesOf(first._id), 2);
    });

    it("every read filters on userId", async () => {
        const a = await api.user("rt-mine-a");
        const b = await api.user("rt-mine-b");
        await send(a, "POST", "/routines", { name: "A's", kind: "gym", exercises: [pushUps()] });
        assert.equal((await routinesOf(a)).length, 1);
        assert.deepEqual(await routinesOf(b), []);
    });
});

describe("GET /workouts/latest", () => {
    /** `n` days before today in the account's zone (Asia/Kolkata), at this time of day. */
    const daysAgo = (n: number, minutes = 0) => new Date(Date.now() - n * 86_400_000 - minutes * 60_000).toISOString();

    it("the newest of that kind with an exercise, on or after the day 60 days ago; else null", async () => {
        const u = await api.user("latest");
        const today = dayKeyInZone(new Date(), "Asia/Kolkata");
        const latest = async (kind: string) => {
            const r = await send(u, "GET", `/workouts/latest?kind=${kind}`);
            assert.equal(r.status, 200, r.text);
            return r.json.data.workout;
        };
        assert.equal(await latest("gym"), null, "nothing yet");
        const old = await workout(u, gym([pushUps(30)], { at: daysAgo(61) }));
        assert.equal(old.day, addDays(today, -61));
        assert.equal(await latest("gym"), null, "61 days ago is too old");
        const edge = await workout(u, gym([pushUps(25)], { at: daysAgo(60) }));
        assert.equal((await latest("gym"))._id, edge._id, "60 days ago still counts");
        const mid = await workout(u, gym([bench()], { at: daysAgo(10, 30) }));
        const later = await workout(u, gym([plank], { at: daysAgo(10) }));
        assert.equal((await latest("gym"))._id, later._id, "the same day: the later one");
        // Newer, but no exercises; or another kind: ignored.
        await workout(u, { clientId: cid(), at: daysAgo(1), kind: "gym", minutes: 45, effort: "moderate" });
        await workout(u, gym([pushUps()], { at: daysAgo(0), kind: "yoga" }));
        assert.deepEqual(await latest("gym"), later);
        assert.equal((await latest("yoga")).kind, "yoga");
        assert.equal(await latest("walk"), null);
        assert.ok(mid);
        // Cleared exercises take a workout out.
        await send(u, "PATCH", `/workouts/${later._id}`, { exercises: [] });
        assert.equal((await latest("gym"))._id, mid._id);

        // Another user's newer workout never shows.
        const other = await api.user("latest-other");
        await workout(other, gym([pushUps()], { at: daysAgo(0) }));
        assert.equal((await latest("gym"))._id, mid._id);
        assert.equal((await latest("gym", )).exercises[0].key, "bench_press");

        for (const q of ["", "?kind=", "?kind=pilates"]) {
            const r = await send(u, "GET", `/workouts/latest${q}`);
            assert.equal(r.status, 400, q);
        }
        assert.equal((await send(u, "GET", "/workouts/latest")).json.message, "Kind of workout isn't one of the options", "the message every missing choice gets (errorMap)");
        assert.equal((await api.send("GET", "/workouts/latest?kind=gym")).status, 401);
    });
});

describe("routines in export, restore and erase", () => {
    const filled = async (tag: string) => {
        const u = await api.user(tag);
        const key = ownKey();
        const w = await workout(u, gym([pushUps(20), { key, name: "Towel rows", measure: "reps", bodyweight: true, sets: [{ reps: 10 }, { reps: 8 }] }]));
        const push = (await send(u, "POST", "/routines", { name: "Push day", fromWorkoutId: w._id })).json.data.routine;
        await send(u, "POST", "/routines", { name: "Stretch", kind: "yoga", minutes: 20, exercises: [plank] });
        await workout(u, gym([pushUps()], { routineId: push._id }));
        return { u, key };
    };
    const exportOf = async (u: TestUser) => {
        const r = await send(u, "GET", "/export?format=json");
        assert.equal(r.status, 200);
        return r.json;
    };
    const byName = <T extends { name: string }>(list: T[]): T[] => [...list].sort((x, y) => x.name.localeCompare(y.name));
    const without = ({ _id: _drop, ...rest }: Record<string, unknown>) => rest;

    it("export, restore, export round-trips routines; a second restore skips them by name", async () => {
        const { u, key } = await filled("rt-export");
        const file = await exportOf(u);
        assert.deepEqual(file.routines, byName(await routinesOf(u)).map(without), "every routine, without _id (oldest first, which is by name here)");
        assert.deepEqual(file.routines.map((r: { name: string; uses: number }) => [r.name, r.uses]), [["Push day", 1], ["Stretch", 0]]);
        assert.ok(file.routines[0].lastUsedAt);
        assert.ok(file.routines[0].exercises.some((e: { key: string }) => e.key === key));

        const to = await api.user("rt-export-to");
        const r = await send(to, "POST", "/restore", file);
        assert.equal(r.status, 200, r.text);
        assert.deepEqual([r.json.data.added.routines, r.json.data.skipped.routines, r.json.data.added.myExercises], [2, 0, 1]);
        assert.deepEqual(byName(await routinesOf(to)).map(without), byName(file.routines));
        const again = await exportOf(to);
        assert.deepEqual(again.routines, file.routines, "the second export's routines are the first's");

        const twice = await send(to, "POST", "/restore", file);
        assert.deepEqual([twice.json.data.added.routines, twice.json.data.skipped.routines], [0, 2]);
        assert.equal((await routinesOf(to)).length, 2);
        // By name, ignoring case and spaces at the ends: the account's own routine stays as it is.
        const named = await api.user("rt-export-named");
        await send(named, "POST", "/routines", { name: "PUSH DAY", kind: "gym", exercises: [plank] });
        const kept = await send(named, "POST", "/restore", file);
        assert.deepEqual([kept.json.data.added.routines, kept.json.data.skipped.routines], [1, 1]);
        assert.deepEqual(byName<{ name: string; exercises: { key: string }[] }>(await routinesOf(named)).map((x) => [x.name, x.exercises.map((e) => e.key)]), [["PUSH DAY", ["plank"]], ["Stretch", ["plank"]]]);
        // A file from before routines restores as it did.
        const { routines: _r, ...old } = file;
        const before = await api.user("rt-export-old");
        const ro = await send(before, "POST", "/restore", old);
        assert.deepEqual([ro.status, ro.json.data.added.routines, ro.json.data.added.workouts], [200, 0, 2]);
    });

    it("an own exercise only a routine names is made from its snapshot; bad routines and the cap refuse the file", async () => {
        const { u, key } = await filled("rt-restore");
        const file = await exportOf(u);
        const snap = await api.user("rt-restore-snap");
        const r = await send(snap, "POST", "/restore", { ...file, myExercises: [], workouts: [] });
        assert.equal(r.status, 200, r.text);
        assert.deepEqual([r.json.data.added.routines, r.json.data.added.myExercises, r.json.data.added.workouts], [2, 1, 0]);
        assert.deepEqual((await send(snap, "GET", "/my-exercises")).json.data.items.map((e: Record<string, unknown>) => [e.key, e.name, e.measure, e.bodyweight]), [[key, "Towel rows", "reps", true]]);

        const bad = await api.user("rt-restore-bad");
        const entry = file.routines[1];
        const parsed = await send(bad, "POST", "/restore", { ...file, routines: [{ ...entry, kind: "sport" }, { ...entry, name: "Empty", exercises: [] }, { ...entry, name: "x".repeat(41) }] });
        assert.deepEqual([parsed.status, parsed.json.message], [400, "3 entries in this file aren't valid, so nothing was added"]);
        assert.deepEqual(parsed.json.issues.map((i: { path: string; message: string }) => [i.path, i.message]), [["routines.0", "Pick the sport"], ["routines.1", "Add an exercise to save a routine"], ["routines.2", "A name can be at most 40 characters"]]);
        const recounted = await send(bad, "POST", "/restore", { ...file, routines: [{ ...entry, exercises: [{ ...entry.exercises[0], measure: "reps", sets: [{ reps: 5 }] }] }] });
        assert.deepEqual([recounted.status, recounted.json.issues[0].path, recounted.json.issues[0].message], [400, "routines.0.exercises.0.measure", '"Plank" is counted in time']);
        assert.equal(await api.db().collection("snw_routines").countDocuments({ userId: oid(bad.id) }), 0);
        assert.equal(await api.db().collection("snw_workouts").countDocuments({ userId: oid(bad.id) }), 0, "nothing else went in either");

        const full = await api.user("rt-restore-full");
        await api.db().collection("snw_routines").insertMany(Array.from({ length: 19 }, (_, i) => ({ userId: oid(full.id), name: `Seed ${i}`, kind: "gym", sport: null, minutes: null, effort: null, exercises: [], uses: 0, lastUsedAt: null, createdAt: new Date(), updatedAt: new Date() })));
        const capped = await send(full, "POST", "/restore", file);
        assert.deepEqual([capped.status, capped.json.code, capped.json.message], [409, "limit_reached", "You can keep up to 20 routines, so nothing was added"]);
        assert.equal(await api.db().collection("snw_workouts").countDocuments({ userId: oid(full.id) }), 0);
        const oneFits = await send(full, "POST", "/restore", { ...file, routines: file.routines.slice(0, 1) });
        assert.deepEqual([oneFits.status, oneFits.json.data.added.routines], [200, 1]);
    });

    it("erase removes them, and no one else's", async () => {
        const { u } = await filled("rt-erase");
        const other = await filled("rt-erase-other");
        const { eraseUser } = await import("../../src/services/eraseService");
        const r = await eraseUser(oid(u.id));
        assert.equal(r.erased.routines, 2);
        assert.equal(await api.db().collection("snw_routines").countDocuments({ userId: oid(u.id) }), 0);
        assert.equal((await routinesOf(other.u)).length, 2);
    });
});
