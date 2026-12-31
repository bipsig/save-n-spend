import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { styleProblems } from "../../src/utils/messages";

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
const bench = { key: "bench_press", measure: "weight", sets: [{ reps: 8, weightG: 50_000 }] };

const weighAll = (u: TestUser, weightG = 70_000) => api.db().collection("snw_weights").insertOne({ userId: oid(u.id), day: "2026-01-01", weightG, at: new Date() });
const raw = (id: string) => api.db().collection("snw_workouts").findOne({ _id: oid(id) });
/** POSTs with the per-user write limit cleared first (each test sends more than 30 writes a minute). */
const post = async (u: TestUser, body: unknown) => { resetUserLimits(u.id); return u.send("POST", "/workouts", body); };
const patch = async (u: TestUser, id: string, body: unknown) => { resetUserLimits(u.id); return u.send("PATCH", `/workouts/${id}`, body); };

describe("the exercise list", () => {
    it("is served by ETag to a signed-in user", async () => {
        const u = await api.user("ex-table");
        const r = await u.send("GET", "/exercises");
        assert.equal(r.status, 200);
        assert.equal(r.headers.get("etag"), '"exercises-v1"');
        assert.match(r.headers.get("cache-control") ?? "", /private, max-age=86400/);
        assert.equal(r.json.data.version, 1);
        assert.equal(r.json.data.exercises.length, 73);
        assert.deepEqual(r.json.data.exercises.find((e: { key: string }) => e.key === "hindu_squat").aliases, ["baithak", "baithaks", "bethak"]);
        const again = await u.send("GET", "/exercises", undefined, { "If-None-Match": '"exercises-v1"' });
        assert.deepEqual([again.status, again.text], [304, ""]);
        assert.equal((await api.send("GET", "/exercises")).status, 401);
    });
});

describe("exercises on a workout", () => {
    it("takes each measure, and a workout without exercises is what it was", async () => {
        const u = await api.user("ex-measures");
        const plain = await post(u, { clientId: cid(), at: nextAt(), kind: "walk", minutes: 30, effort: "easy" });
        assert.equal(plain.status, 201, plain.text);
        assert.deepEqual(plain.json.data.workout.exercises, []);
        const stored = await raw(plain.json.data.workout._id);
        assert.ok(stored && !("exercises" in stored), "no field stored, as on a workout from before");

        const r = await post(u, gym([
            { key: "push_up", measure: "reps", sets: [{ reps: 15 }, { reps: 12, weightG: 10_000 }] },
            { key: "bench_press", measure: "weight", sets: [{ reps: 12, weightG: 0 }, { reps: 8, weightG: 500_000 }] },
            { key: "plank", measure: "time", sets: [{ seconds: 60 }, { seconds: 30, weightG: 300_000 }] },
        ]));
        assert.equal(r.status, 201, r.text);
        assert.deepEqual(r.json.data.workout.exercises, [
            { key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, sets: [{ reps: 15 }, { reps: 12, weightG: 10_000 }] },
            { key: "bench_press", name: "Bench press", measure: "weight", bodyweight: false, sets: [{ reps: 12, weightG: 0 }, { reps: 8, weightG: 500_000 }] },
            { key: "plank", name: "Plank", measure: "time", bodyweight: true, sets: [{ seconds: 60 }, { seconds: 30, weightG: 300_000 }] },
        ]);
        const list = await u.send("GET", `/workouts?from=${r.json.data.workout.day}&to=${r.json.data.workout.day}`);
        assert.deepEqual(list.json.data.items[0].exercises, r.json.data.workout.exercises);
    });

    it("refuses the wrong fields for a measure, and every cap at its edge", async () => {
        const u = await api.user("ex-caps");
        const sets = (n: number, s: Record<string, number> = { reps: 10 }) => Array.from({ length: n }, () => s);
        const ex = (key: string, measure: string, s: unknown[]) => ({ key, measure, sets: s });
        const many = (n: number, perEx: number) => ["push_up", "pull_up", "chin_up", "dip", "bench_dip", "lunge", "jump_squat", "glute_bridge", "calf_raise", "step_up", "crunch", "sit_up", "leg_raise", "russian_twist", "bicycle_crunch", "mountain_climber", "burpee", "jumping_jack", "knee_push_up", "incline_push_up", "decline_push_up"].slice(0, n).map((k) => ex(k, "reps", sets(perEx)));
        const cases: [unknown, number, string | null][] = [
            [[ex("push_up", "reps", [{ seconds: 30 }])], 400, "Each set needs its reps"],
            [[ex("push_up", "reps", [{ reps: 10, seconds: 30 }])], 400, "That set has a figure this exercise doesn't count"],
            [[ex("bench_press", "weight", [{ reps: 10 }])], 400, "Each set needs its weight"],
            [[ex("plank", "time", [{ reps: 10 }])], 400, "Each set needs its time"],
            [[ex("push_up", "reps", [{ reps: 10, kg: 5 }])], 400, "This request had something the server didn't expect. Please update the app"],
            [[{ ...pushUps(), sets: [] }], 400, "Add at least one set"],
            [[pushUps(), pushUps()], 400, "That exercise is in this workout already. Add sets to that one"],
            [[ex("no_such_move", "reps", sets(1))], 400, "We don't know that exercise"],
            [[ex("Push Up", "reps", sets(1))], 400, "We don't know that exercise"],
            [[ex("push_up", "reps", sets(1, { reps: 0 }))], 400, "Reps can be from 1 to 1,000"],
            [[ex("push_up", "reps", sets(1, { reps: 1000 }))], 201, null],
            [[ex("push_up", "reps", sets(1, { reps: 1001 }))], 400, "Reps can be from 1 to 1,000"],
            [[ex("push_up", "reps", sets(1, { reps: 2.5 }))], 400, "Reps can be from 1 to 1,000"],
            [[ex("bench_press", "weight", sets(1, { reps: 1, weightG: 500_001 }))], 400, "Weight can be up to 500 kg"],
            [[ex("bench_press", "weight", sets(1, { reps: 1, weightG: -1 }))], 400, "Weight can be up to 500 kg"],
            [[ex("push_up", "reps", sets(1, { reps: 5, weightG: 300_001 }))], 400, "Added weight can be up to 300 kg"],
            [[ex("push_up", "reps", sets(1, { reps: 5, weightG: 0 }))], 400, "Added weight can be up to 300 kg"],
            [[ex("plank", "time", sets(1, { seconds: 7200 }))], 201, null],
            [[ex("plank", "time", sets(1, { seconds: 7201 }))], 400, "A set can be up to 2 hours"],
            [[ex("plank", "time", sets(1, { seconds: 0 }))], 400, "A set can be up to 2 hours"],
            [[ex("push_up", "reps", sets(20))], 201, null],
            [[ex("push_up", "reps", sets(21))], 400, "An exercise can have up to 20 sets"],
            [many(20, 5), 201, null],
            [many(21, 1), 400, "A workout can have up to 20 exercises"],
            [[...many(5, 20), ex("plank", "time", sets(1, { seconds: 10 }))], 400, "A workout can have up to 100 sets"],
            [[ex(ownKey(), "reps", sets(1))], 400, "A new exercise needs its name and whether it uses equipment"],
            [[{ ...ex(ownKey(), "reps", sets(1)), name: "x".repeat(41), bodyweight: true }], 400, "A name can be at most 40 characters"],
            [[{ ...ex(ownKey(), "weight", sets(1, { reps: 5, weightG: 1000 })), name: "Odd lift", bodyweight: true }], 400, "An exercise counted in reps and weight uses equipment"],
        ];
        for (const [exercises, status, message] of cases) {
            const r = await post(u, gym(exercises));
            assert.equal(r.status, status, `${JSON.stringify(exercises).slice(0, 120)} → ${r.text.slice(0, 200)}`);
            if (message) {
                assert.equal(r.json.message, message);
                if (!message.startsWith('"')) assert.deepEqual(styleProblems(message), [], message);
            }
        }
        assert.equal((await post(u, gym(many(5, 20)))).status, 201, "100 sets in all is the edge");
    });

    it("takes a library exercise's name, measure and bodyweight from the table, never the body", async () => {
        const u = await api.user("ex-library");
        const r = await post(u, gym([{ key: "push_up", name: "Totally different", measure: "reps", bodyweight: false, sets: [{ reps: 20 }] }]));
        assert.equal(r.status, 201, r.text);
        assert.deepEqual(r.json.data.workout.exercises[0], { key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, sets: [{ reps: 20 }] });
        const wrong = await post(u, gym([{ key: "push_up", measure: "weight", sets: [{ reps: 8, weightG: 20_000 }] }]));
        assert.deepEqual([wrong.status, wrong.json.message, wrong.json.issues[0].path], [400, '"Push-ups" is counted in reps', "exercises.0.measure"]);
        assert.equal((await u.send("GET", "/my-exercises")).json.data.items.length, 0, "a library key makes no own exercise");
    });

    it("creates your own exercise from the first workout that uses it, and keeps it to you", async () => {
        const a = await api.user("ex-own-a");
        const b = await api.user("ex-own-b");
        const key = ownKey();
        const made = await post(a, gym([{ key, name: "Archer push-up", measure: "reps", bodyweight: true, sets: [{ reps: 6 }] }]));
        assert.equal(made.status, 201, made.text);
        assert.deepEqual(made.json.data.workout.exercises[0], { key, name: "Archer push-up", measure: "reps", bodyweight: true, sets: [{ reps: 6 }] });
        const mine = (await a.send("GET", "/my-exercises")).json.data.items;
        assert.deepEqual(mine.map((e: Record<string, unknown>) => [e.key, e.name, e.measure, e.bodyweight]), [[key, "Archer push-up", "reps", true]]);
        // Once it exists, the body's name and bodyweight are ignored.
        const again = await post(a, gym([{ key, name: "Something else", measure: "reps", bodyweight: false, sets: [{ reps: 7 }] }]));
        assert.deepEqual([again.json.data.workout.exercises[0].name, again.json.data.workout.exercises[0].bodyweight], ["Archer push-up", true]);
        const remeasured = await post(a, gym([{ key, measure: "time", sets: [{ seconds: 30 }] }]));
        assert.deepEqual([remeasured.status, remeasured.json.message], [400, '"Archer push-up" is counted in reps']);

        // Another user's key never resolves: without a name it's unknown to them; with one it's their own.
        const theirs = await post(b, gym([{ key, measure: "reps", sets: [{ reps: 6 }] }]));
        assert.deepEqual([theirs.status, theirs.json.message], [400, "A new exercise needs its name and whether it uses equipment"]);
        const own = await post(b, gym([{ key, name: "My archer", measure: "reps", bodyweight: true, sets: [{ reps: 6 }] }]));
        assert.equal(own.json.data.workout.exercises[0].name, "My archer");
        assert.equal((await a.send("GET", "/my-exercises")).json.data.items[0].name, "Archer push-up", "the first user's is untouched");

        // A name that is a built-in name or alias, or one of yours, is refused, and nothing is saved.
        const clashes: [string, string][] = [["dand", '"Hindu push-ups" is in the list already'], ["Push ups", '"Push-ups" is in the list already'], ["archer PUSH-UP", 'You already have an exercise called "archer PUSH-UP"']];
        for (const [name, message] of clashes) {
            const r = await post(a, gym([{ key: ownKey(), name, measure: "reps", bodyweight: true, sets: [{ reps: 1 }] }]));
            assert.deepEqual([r.status, r.json.message, r.json.issues[0].path], [400, message, "exercises.0.name"]);
        }
        const twoNew = await post(a, gym([{ key: ownKey(), name: "Wide dips", measure: "reps", bodyweight: true, sets: [{ reps: 1 }] }, { key: ownKey(), name: "wide  dips", measure: "reps", bodyweight: true, sets: [{ reps: 1 }] }]));
        assert.deepEqual([twoNew.status, twoNew.json.issues[0].path], [400, "exercises.1.name"]);
        assert.equal((await a.send("GET", "/my-exercises")).json.data.items.length, 1);
    });

    it("caps your own exercises at 200, and a refused workout saves neither", async () => {
        const u = await api.user("ex-own-cap");
        await api.db().collection("snw_myexercises").insertMany(Array.from({ length: 199 }, (_, i) => ({ userId: oid(u.id), key: `m:seed${String(i).padStart(6, "0")}`, name: `Seed ${i}`, nameKey: `seed ${i}`, measure: "reps", bodyweight: true })));
        const at200 = await post(u, gym([{ key: ownKey(), name: "Number 200", measure: "reps", bodyweight: true, sets: [{ reps: 1 }] }]));
        assert.equal(at200.status, 201, at200.text);
        const body = gym([{ key: ownKey(), name: "Number 201", measure: "reps", bodyweight: true, sets: [{ reps: 1 }] }]);
        const over = await post(u, body);
        assert.deepEqual([over.status, over.json.code, over.json.message], [409, "limit_reached", "You have 200 of your own exercises. Delete one to add another"]);
        assert.equal(await api.db().collection("snw_workouts").countDocuments({ userId: oid(u.id), clientId: body.clientId }), 0, "the workout went with it");
        const put = await u.send("PUT", `/my-exercises/${ownKey()}`, { name: "Number 201", measure: "reps", bodyweight: true });
        assert.deepEqual([put.status, put.json.code], [409, "limit_reached"]);
        assert.equal(await api.db().collection("snw_myexercises").countDocuments({ userId: oid(u.id) }), 200);
    });

    it("an edit without exercises keeps them; with [] clears them; with a list replaces them", async () => {
        const u = await api.user("ex-patch");
        await weighAll(u);
        const w = (await post(u, gym([pushUps(20), plank]))).json.data.workout;
        assert.equal(w.activityCode, "02022");
        // What a 0.2.0 phone sends when the minutes change.
        const old = await patch(u, w._id, { kind: "gym", sport: null, minutes: 60, effort: "moderate" });
        assert.equal(old.status, 200, old.text);
        assert.deepEqual(old.json.data.workout.exercises, w.exercises);
        assert.deepEqual([old.json.data.workout.minutes, old.json.data.workout.activityCode, old.json.data.workout.kcalBurned], [60, "02022", 270]);
        const note = await patch(u, w._id, { note: "felt fine" });
        assert.deepEqual(note.json.data.workout.exercises, w.exercises);
        const replaced = await patch(u, w._id, { exercises: [bench] });
        assert.deepEqual(replaced.json.data.workout.exercises.map((e: { key: string }) => e.key), ["bench_press"]);
        assert.equal(replaced.json.data.workout.activityCode, "02061", "a weighted exercise is Gym's own row");
        const cleared = await patch(u, w._id, { exercises: [] });
        assert.deepEqual([cleared.json.data.workout.exercises, cleared.json.data.workout.activityCode], [[], "02061"]);
        const stored = await raw(w._id);
        assert.ok(stored && !("exercises" in stored), "cleared means no field, as before exercises");
        assert.equal((await patch(u, w._id, { exercises: [pushUps(), pushUps()] })).status, 400);
    });

    it("an edit keeps one of your exercises you deleted, if the workout already holds it", async () => {
        const u = await api.user("ex-deleted");
        const key = ownKey();
        const w = (await post(u, gym([{ key, name: "Towel rows", measure: "reps", bodyweight: true, sets: [{ reps: 10 }] }]))).json.data.workout;
        assert.equal((await u.send("DELETE", `/my-exercises/${key}`)).status, 204);
        assert.equal((await u.send("DELETE", `/my-exercises/${key}`)).status, 404);
        assert.equal((await u.send("GET", "/my-exercises")).json.data.items.length, 0);
        const r = await patch(u, w._id, { exercises: [{ key, measure: "reps", sets: [{ reps: 12 }] }, pushUps()] });
        assert.equal(r.status, 200, r.text);
        assert.deepEqual(r.json.data.workout.exercises[0], { key, name: "Towel rows", measure: "reps", bodyweight: true, sets: [{ reps: 12 }] });
        assert.equal((await patch(u, w._id, { exercises: [{ key, measure: "time", sets: [{ seconds: 5 }] }] })).status, 400, "its measure still holds");
        assert.equal((await u.send("GET", "/my-exercises")).json.data.items.length, 0, "the edit didn't bring it back");
        // A workout that never held it: it's new again, so it needs a name.
        const other = await post(u, gym([{ key, measure: "reps", sets: [{ reps: 1 }] }]));
        assert.equal(other.status, 400);
    });

    it("calories: all bodyweight is calisthenics, sets never change the figure, other kinds ignore exercises", async () => {
        const u = await api.user("ex-kcal");
        await weighAll(u);
        const kcal = async (body: Record<string, unknown>) => {
            const r = await post(u, body);
            assert.equal(r.status, 201, r.text);
            return [r.json.data.workout.activityCode, r.json.data.workout.met10, r.json.data.workout.kcalBurned];
        };
        // 70 kg, 40 minutes.
        assert.deepEqual(await kcal(gym(undefined)), ["02061", 50, 230]);
        assert.deepEqual(await kcal(gym([])), ["02061", 50, 230]);
        assert.deepEqual(await kcal(gym([pushUps(), plank])), ["02022", 38, 180]);
        assert.deepEqual(await kcal(gym([pushUps(), plank], { effort: "easy" })), ["02024", 28, 130]);
        assert.deepEqual(await kcal(gym([pushUps(), plank], { effort: "hard" })), ["02020", 75, 350]);
        assert.deepEqual(await kcal(gym([pushUps(), bench])), ["02061", 50, 230]);
        assert.deepEqual(await kcal(gym([{ key: "treadmill", measure: "time", sets: [{ seconds: 600 }] }])), ["02061", 50, 230], "a machine isn't bodyweight");
        assert.deepEqual(await kcal(gym([{ key: "push_up", measure: "reps", sets: Array.from({ length: 20 }, () => ({ reps: 1000 })) }])), ["02022", 38, 180], "20,000 push-ups read as the same 40 minutes");
        assert.deepEqual(await kcal(gym([pushUps(), plank], { kind: "yoga" })), ["02180", 35, 160]);
        assert.deepEqual(await kcal(gym([pushUps()], { kind: "other" })), [null, null, null]);
        // Own bodyweight exercises count as bodyweight too.
        assert.deepEqual(await kcal(gym([{ key: ownKey(), name: "Wall push", measure: "reps", bodyweight: true, sets: [{ reps: 10 }] }])), ["02022", 38, 180]);
        assert.deepEqual(await kcal(gym([{ key: ownKey(), name: "Band pull", measure: "reps", bodyweight: false, sets: [{ reps: 10 }] }])), ["02061", 50, 230]);
    });
});

describe("your own exercises", () => {
    it("PUT creates or renames, past workouts keep their name; measure never changes; DELETE hides it", async () => {
        const u = await api.user("ex-put");
        const key = ownKey();
        const made = await u.send("PUT", `/my-exercises/${key}`, { name: " Ring rows ", measure: "reps", bodyweight: true });
        assert.equal(made.status, 200, made.text);
        assert.deepEqual([made.json.data.myExercise.key, made.json.data.myExercise.name], [key, "Ring rows"]);
        const w = (await post(u, gym([{ key, measure: "reps", sets: [{ reps: 8 }] }]))).json.data.workout;
        assert.equal(w.exercises[0].name, "Ring rows");
        const renamed = await u.send("PUT", `/my-exercises/${key}`, { name: "Ring row", measure: "reps", bodyweight: true });
        assert.equal(renamed.json.data.myExercise.name, "Ring row");
        const list = await u.send("GET", `/workouts?from=${w.day}&to=${w.day}`);
        assert.equal(list.json.data.items[0].exercises[0].name, "Ring rows", "a rename never rewrites history");
        assert.equal((await post(u, gym([{ key, measure: "reps", sets: [{ reps: 9 }] }]))).json.data.workout.exercises[0].name, "Ring row");
        for (const body of [{ name: "Ring row", measure: "time", bodyweight: true }, { name: "Ring row", measure: "reps", bodyweight: false }]) {
            const r = await u.send("PUT", `/my-exercises/${key}`, body);
            assert.deepEqual([r.status, r.json.message], [400, "An exercise's way of counting can't change"]);
        }
        assert.deepEqual([(await u.send("PUT", `/my-exercises/${ownKey()}`, { name: "Plank", measure: "time", bodyweight: true })).json.message], ['"Plank" is in the list already']);
        assert.equal((await u.send("PUT", `/my-exercises/${ownKey()}`, { name: "ring ROW", measure: "reps", bodyweight: true })).status, 400);
        assert.equal((await u.send("PUT", `/my-exercises/${ownKey()}`, { name: "", measure: "reps", bodyweight: true })).json.message, "Name is required");
        assert.equal((await u.send("PUT", "/my-exercises/push_up", { name: "Mine", measure: "reps", bodyweight: true })).status, 404, "a library key isn't yours to change");
        assert.equal((await u.send("PUT", `/my-exercises/${key}`, { name: "Ring row", measure: "reps", bodyweight: true, extra: 1 })).status, 400);
        const other = await api.user("ex-put-other");
        assert.equal((await other.send("DELETE", `/my-exercises/${key}`)).status, 404, "another user's key is theirs alone");
        assert.equal((await u.send("DELETE", `/my-exercises/${key}`)).status, 204);
        assert.equal((await u.send("GET", `/workouts?from=${w.day}&to=${w.day}`)).json.data.items[0].exercises[0].name, "Ring rows", "deleting keeps history");
        assert.equal((await api.send("GET", "/my-exercises")).status, 401);
    });
});

describe("export, restore and erase with exercises", () => {
    const filled = async (tag: string) => {
        const u = await api.user(tag);
        await u.send("PUT", "/weights/2026-12-01", { weightG: 70_000 });
        const key = ownKey();
        const w1 = (await post(u, { clientId: cid(), at: "2026-12-20T12:30:00Z", kind: "gym", minutes: 40, effort: "moderate", exercises: [pushUps(20), { key, name: "Towel rows", measure: "reps", bodyweight: true, sets: [{ reps: 10 }, { reps: 8 }] }] })).json.data.workout;
        const w2 = (await post(u, { clientId: cid(), at: "2026-12-21T12:30:00Z", kind: "gym", minutes: 50, effort: "hard", exercises: [bench, { key: "plank", measure: "time", sets: [{ seconds: 65, weightG: 10_000 }] }] })).json.data.workout;
        await post(u, { clientId: cid(), at: "2026-12-22T12:30:00Z", kind: "walk", minutes: 30, effort: "easy" });
        resetUserLimits(u.id);
        return { u, key, w1, w2 };
    };
    const exportOf = async (u: TestUser, format = "json") => {
        const r = await u.send("GET", `/export?format=${format}`);
        assert.equal(r.status, 200);
        resetUserLimits(u.id);
        return r;
    };

    it("JSON carries exercises and own exercises, and round-trips through restore with the same calories", async () => {
        const { u, key, w1, w2 } = await filled("ex-export");
        const file = (await exportOf(u)).json;
        assert.deepEqual(file.myExercises.map((e: Record<string, unknown>) => [e.key, e.name, e.measure, e.bodyweight]), [[key, "Towel rows", "reps", true]]);
        assert.deepEqual(file.workouts.map((w: { exercises: unknown[] }) => w.exercises.length), [2, 2, 0]);
        assert.equal(file.version, 1);

        const to = await api.user("ex-restore-to");
        const r = await to.send("POST", "/restore", file);
        assert.equal(r.status, 200, r.text);
        assert.deepEqual([r.json.data.added.workouts, r.json.data.added.myExercises, r.json.data.added.weights], [3, 1, 1]);
        const back = (await to.send("GET", "/workouts?from=2026-12-20&to=2026-12-22")).json.data.items.reverse();
        assert.deepEqual(back.map((w: Record<string, unknown>) => [w.exercises, w.activityCode, w.kcalBurned]), [
            [w1.exercises, "02022", w1.kcalBurned], [w2.exercises, "02050", w2.kcalBurned], [[], "17170", back[2].kcalBurned],
        ]);
        assert.equal(w1.kcalBurned, 180);
        assert.deepEqual((await to.send("GET", "/my-exercises")).json.data.items.map((e: { key: string }) => e.key), [key]);
        resetUserLimits(to.id);
        const again = await to.send("POST", "/restore", file);
        assert.deepEqual([again.json.data.added.myExercises, again.json.data.skipped.myExercises, again.json.data.added.workouts], [0, 1, 0]);
    });

    it("restores a 0.2.x file unchanged, makes a missing own exercise from the workout's snapshot, and refuses a bad one", async () => {
        const { u, key } = await filled("ex-old");
        const file = (await exportOf(u)).json;
        // A 0.2.x file: no myExercises section, no exercises on workouts.
        const { myExercises: _m, ...rest } = file;
        const old = { ...rest, workouts: file.workouts.map(({ exercises: _e, ...w }: Record<string, unknown>) => w) };
        const a = await api.user("ex-old-to");
        const ra = await a.send("POST", "/restore", old);
        assert.equal(ra.status, 200, ra.text);
        assert.deepEqual([ra.json.data.added.workouts, ra.json.data.added.myExercises], [3, 0]);
        const plain = (await a.send("GET", "/workouts?from=2026-12-20&to=2026-12-20")).json.data.items[0];
        assert.deepEqual([plain.exercises, plain.activityCode], [[], "02061"], "a Gym workout without exercises keeps Gym's row");

        // The workout names an own key the file's list doesn't have: made from the snapshot.
        const b = await api.user("ex-snap-to");
        const rb = await b.send("POST", "/restore", { ...file, myExercises: [] });
        assert.equal(rb.status, 200, rb.text);
        assert.equal(rb.json.data.added.myExercises, 1);
        assert.deepEqual((await b.send("GET", "/my-exercises")).json.data.items.map((e: Record<string, unknown>) => [e.key, e.name, e.measure, e.bodyweight]), [[key, "Towel rows", "reps", true]]);

        const c = await api.user("ex-bad-to");
        const bad = structuredClone(file);
        bad.workouts[0].exercises[0].measure = "time";
        bad.workouts[0].exercises[0].sets = [{ seconds: 30 }];
        bad.workouts[1].exercises[0].key = "no_such_move";
        bad.myExercises[0].measure = "time";
        const rc = await c.send("POST", "/restore", bad);
        assert.deepEqual([rc.status, rc.json.message], [400, "3 entries in this file aren't valid, so nothing was added"]);
        assert.deepEqual(rc.json.issues.map((i: { path: string }) => i.path), ["workouts.0.exercises.0.measure", "workouts.0.exercises.1.measure", "workouts.1.exercises.0.key"]);
        assert.equal(await api.db().collection("snw_workouts").countDocuments({ userId: oid(c.id) }), 0);
        assert.equal(await api.db().collection("snw_myexercises").countDocuments({ userId: oid(c.id) }), 0);
    });

    it("SNW-127: an own exercise whose name the account uses under another key is skipped, and its workouts keep their saved names", async () => {
        const { u, key } = await filled("ex-clash-src");
        const file = (await exportOf(u)).json;
        const own = async (who: TestUser) => (await who.send("GET", "/my-exercises")).json.data.items.map((e: { key: string; name: string }) => [e.key, e.name]);
        const towel = async (who: TestUser) => (await who.send("GET", "/workouts?from=2026-12-20&to=2026-12-20")).json.data.items[0]
            .exercises.filter((e: { key: string }) => e.key.startsWith("m:")).map((e: { key: string; name: string; measure: string; sets: unknown[] }) => [e.key, e.name, e.measure, e.sets.length]);

        const d = await api.user("ex-clash-to");
        const mine = ownKey();
        await d.send("PUT", `/my-exercises/${mine}`, { name: "towel rows", measure: "reps", bodyweight: true });
        const rd = await d.send("POST", "/restore", file);
        assert.equal(rd.status, 200, rd.text);
        assert.deepEqual([rd.json.data.added.workouts, rd.json.data.added.myExercises, rd.json.data.skipped.myExercises, rd.json.data.nameClashes], [3, 0, 0, 1]);
        assert.deepEqual(await own(d), [[mine, "towel rows"]], "the account's own exercise stays as it is, and no second one is made");
        assert.deepEqual(await towel(d), [[key, "Towel rows", "reps", 2]], "the workout keeps the file's key and the name it was saved with");

        // The same when the file has no own list and the workout's snapshot would make it.
        const s = await api.user("ex-clash-snap");
        await s.send("PUT", `/my-exercises/${ownKey()}`, { name: "Towel Rows", measure: "reps", bodyweight: true });
        const rs = await s.send("POST", "/restore", { ...file, myExercises: [] });
        assert.equal(rs.status, 200, rs.text);
        assert.deepEqual([rs.json.data.added.workouts, rs.json.data.added.myExercises, rs.json.data.nameClashes], [3, 0, 1]);
        assert.deepEqual(await towel(s), [[key, "Towel rows", "reps", 2]]);
        resetUserLimits(d.id);
        resetUserLimits(s.id);
    });

    it("restore keeps the name each past workout was saved with after a rename, kept or deleted (SNW-134)", async () => {
        const u = await api.user("ex-rename-src");
        const kept = ownKey();
        const gone = ownKey();
        await u.send("PUT", `/my-exercises/${kept}`, { name: "Old name", measure: "reps", bodyweight: true });
        await u.send("PUT", `/my-exercises/${gone}`, { name: "Farmer carry walk", measure: "time", bodyweight: false });
        const at = (d: number) => `2026-12-${d}T12:30:00Z`;
        await post(u, { clientId: cid(), at: at(10), kind: "gym", minutes: 40, effort: "moderate", exercises: [{ key: kept, measure: "reps", sets: [{ reps: 10 }] }, { key: gone, measure: "time", sets: [{ seconds: 60 }] }] });
        await u.send("PUT", `/my-exercises/${kept}`, { name: "New name", measure: "reps", bodyweight: true });
        await u.send("PUT", `/my-exercises/${gone}`, { name: "Farmer's carry", measure: "time", bodyweight: false });
        await post(u, { clientId: cid(), at: at(11), kind: "gym", minutes: 40, effort: "moderate", exercises: [{ key: kept, measure: "reps", sets: [{ reps: 12 }] }, { key: gone, measure: "time", sets: [{ seconds: 60 }] }] });
        resetUserLimits(u.id);
        assert.equal((await u.send("DELETE", `/my-exercises/${gone}`)).status, 204);
        const names = async (who: TestUser) => (await who.send("GET", "/workouts?from=2026-12-10&to=2026-12-11")).json.data.items
            .reverse().map((w: { day: string; exercises: { name: string; bodyweight: boolean }[] }) => [w.day, ...w.exercises.map((e) => `${e.name}/${e.bodyweight}`)]);
        const want = [["2026-12-10", "Old name/true", "Farmer carry walk/false"], ["2026-12-11", "New name/true", "Farmer's carry/false"]];
        assert.deepEqual(await names(u), want);

        const file = (await exportOf(u)).json;
        // A file whose entry says another bodyweight still gets the own exercise's.
        file.workouts[0].exercises[0].bodyweight = false;
        const to = await api.user("ex-rename-to");
        const r = await to.send("POST", "/restore", file);
        assert.equal(r.status, 200, r.text);
        assert.deepEqual(await names(to), want, "restore never rewrites a past workout's name");
        assert.deepEqual((await to.send("GET", "/my-exercises")).json.data.items.map((e: { key: string; name: string }) => [e.key, e.name]).sort(),
            [[gone, "Farmer carry walk"], [kept, "New name"]].sort(), "the deleted one is made from the first snapshot, as before");
        resetUserLimits(to.id);
    });

    it("CSV gains the exercise count and one row per set", async () => {
        const { u, key } = await filled("ex-csv");
        const text = (await exportOf(u, "csv")).text;
        assert.ok(text.includes(",kcal_burned_estimate,exercises\n"));
        assert.ok(/\n2026-12-20,[^\n]*,02022,3\.8,70,180,2\n/.test(text), text.slice(text.indexOf("Workouts"), text.indexOf("Exercises")));
        const block = text.slice(text.indexOf("\nExercises\n") + 1, text.indexOf("\nWeights\n"));
        assert.deepEqual(block.trim().split("\n"), [
            "Exercises",
            "day,at,workout_kind,exercise,exercise_key,measure,set,reps,weight_kg,seconds",
            "2026-12-20,2026-12-20T12:30:00.000Z,gym,Push-ups,push_up,reps,1,20,,",
            `2026-12-20,2026-12-20T12:30:00.000Z,gym,Towel rows,${key},reps,1,10,,`,
            `2026-12-20,2026-12-20T12:30:00.000Z,gym,Towel rows,${key},reps,2,8,,`,
            "2026-12-21,2026-12-21T12:30:00.000Z,gym,Bench press,bench_press,weight,1,8,50,",
            "2026-12-21,2026-12-21T12:30:00.000Z,gym,Plank,plank,time,1,,10,65",
        ]);
        assert.ok(text.includes("Exercise list: Snack n Sweat's own."));
    });
});
