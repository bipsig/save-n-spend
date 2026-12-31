import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";
import { addDays } from "../../src/utils/timezone";
import { libraryExercise } from "../../src/data/exercises";
import MyExerciseModel from "../../src/models/MyExercise";
import WorkoutModel from "../../src/models/Workout";
import { buildSessions, recentExerciseSessions, type Held } from "../../src/services/exerciseReads";
import { exerciseBests } from "../../src/services/highlightSnapshotMath";

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);
const cid = () => `x-${randomBytes(6).toString("hex")}`;
const ownKey = () => `m:${randomBytes(8).toString("hex").slice(0, 10)}`;
/** Noon UTC on a day key, which is the same day in Asia/Kolkata. */
const on = (day: string, hour = 12) => `${day}T${String(hour).padStart(2, "0")}:00:00Z`;
const gymOn = (day: string, exercises: unknown, hour = 12) => ({ clientId: cid(), at: on(day, hour), kind: "gym", minutes: 40, effort: "moderate", exercises });

const send = async (u: TestUser, method: string, path: string, body?: unknown) => { resetUserLimits(u.id); return u.send(method, path, body); };
const workout = async (u: TestUser, body: unknown) => {
    const r = await send(u, "POST", "/workouts", body);
    assert.equal(r.status, 201, r.text);
    return r.json.data.workout;
};
const stats = async (u: TestUser) => {
    const r = await send(u, "GET", "/exercises/stats");
    assert.equal(r.status, 200, r.text);
    return r.json.data.items;
};
const history = (u: TestUser, key: string, from: string, to: string) => send(u, "GET", `/exercises/${encodeURIComponent(key)}/history?from=${from}&to=${to}`);

describe("GET /exercises/stats", () => {
    it("one row per exercise: sessions, days, last sets and the best per measure, last done first", async () => {
        const u = await api.user("stats");
        assert.deepEqual(await stats(u), []);
        await workout(u, gymOn("2026-09-01", [
            { key: "bench_press", measure: "weight", sets: [{ reps: 10, weightG: 40_000 }, { reps: 8, weightG: 50_000 }] },
            { key: "push_up", measure: "reps", sets: [{ reps: 20 }, { reps: 30, weightG: 10_000 }] },
            { key: "plank", measure: "time", sets: [{ seconds: 60 }] },
        ]));
        await workout(u, gymOn("2026-09-05", [
            { key: "bench_press", measure: "weight", sets: [{ reps: 6, weightG: 50_000 }, { reps: 8, weightG: 50_000 }] },
            { key: "push_up", measure: "reps", sets: [{ reps: 25 }] },
        ]));
        await workout(u, gymOn("2026-09-09", [
            { key: "bench_press", measure: "weight", sets: [{ reps: 12, weightG: 45_000 }] },
            { key: "plank", measure: "time", sets: [{ seconds: 90, weightG: 20_000 }, { seconds: 75 }] },
        ]));
        await workout(u, { clientId: cid(), at: on("2026-09-10"), kind: "walk", minutes: 30, effort: "easy" });
        await workout(u, gymOn("2026-09-11", [{ key: "pull_up", measure: "reps", sets: [{ reps: 5, weightG: 5_000 }] }]));
        const rows = await stats(u);
        assert.deepEqual(rows, [
            { key: "pull_up", name: "Pull-ups", measure: "reps", bodyweight: true, sessions: 1, firstDay: "2026-09-11", lastDay: "2026-09-11", lastSets: [{ reps: 5, weightG: 5_000 }], best: null, bestDay: null },
            // A full tie at 50 kg × 8 keeps the earlier day.
            { key: "bench_press", name: "Bench press", measure: "weight", bodyweight: false, sessions: 3, firstDay: "2026-09-01", lastDay: "2026-09-09", lastSets: [{ reps: 12, weightG: 45_000 }], best: { reps: 8, weightG: 50_000 }, bestDay: "2026-09-01" },
            // Added weight is left out of the best: 75 s beats a weighted 90 s, and 25 push-ups a weighted 30.
            { key: "plank", name: "Plank", measure: "time", bodyweight: true, sessions: 2, firstDay: "2026-09-01", lastDay: "2026-09-09", lastSets: [{ seconds: 90, weightG: 20_000 }, { seconds: 75 }], best: { seconds: 75 }, bestDay: "2026-09-09" },
            { key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, sessions: 2, firstDay: "2026-09-01", lastDay: "2026-09-05", lastSets: [{ reps: 25 }], best: { reps: 25 }, bestDay: "2026-09-05" },
        ]);

        // An edit that moves a workout's day, or clears its exercises, shows at once.
        const later = await workout(u, gymOn("2026-09-12", [{ key: "push_up", measure: "reps", sets: [{ reps: 40 }] }]));
        assert.deepEqual((await stats(u))[0], { key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, sessions: 3, firstDay: "2026-09-01", lastDay: "2026-09-12", lastSets: [{ reps: 40 }], best: { reps: 40 }, bestDay: "2026-09-12" });
        await send(u, "PATCH", `/workouts/${later._id}`, { exercises: [] });
        assert.equal((await stats(u)).find((s: { key: string }) => s.key === "push_up").sessions, 2);
        // Deleting a workout takes it out too.
        await send(u, "DELETE", `/workouts/${later._id}`);
        assert.equal((await stats(u)).length, 4);
    });

    it("an own exercise shows its current name after a rename, and stays listed once deleted", async () => {
        const u = await api.user("stats-own");
        const key = ownKey();
        await workout(u, gymOn("2026-08-01", [{ key, name: "Towel rows", measure: "reps", bodyweight: true, sets: [{ reps: 10 }] }]));
        assert.equal((await send(u, "PUT", `/my-exercises/${key}`, { name: "Towel row", measure: "reps", bodyweight: true })).status, 200);
        await workout(u, gymOn("2026-08-03", [{ key, measure: "reps", sets: [{ reps: 12 }] }]));
        // Renamed again after the last workout: the workouts hold older names, the stats the current one.
        await send(u, "PUT", `/my-exercises/${key}`, { name: "Door rows", measure: "reps", bodyweight: true });
        const [row] = await stats(u);
        assert.deepEqual([row.key, row.name, row.sessions, row.best, row.bestDay], [key, "Door rows", 2, { reps: 12 }, "2026-08-03"]);
        const days = (await send(u, "GET", "/workouts?from=2026-08-01&to=2026-08-03")).json.data.items.map((w: { exercises: { name: string }[] }) => w.exercises[0].name);
        assert.deepEqual(days, ["Towel row", "Towel rows"], "history keeps the names it was saved with");

        assert.equal((await send(u, "DELETE", `/my-exercises/${key}`)).status, 204);
        const [gone] = await stats(u);
        assert.deepEqual([gone.key, gone.name, gone.measure, gone.bodyweight, gone.sessions], [key, "Towel row", "reps", true, 2], "deleted: the newest workout's name");
    });

    it("counts only Gym, Yoga and Other workouts; exercises kept on a workout edited to another kind are not counted, nor deleted (SNW-135)", async () => {
        const u = await api.user("stats-kinds");
        const gym = await workout(u, gymOn("2026-10-01", [{ key: "push_up", measure: "reps", sets: [{ reps: 30 }] }]));
        await workout(u, { ...gymOn("2026-10-02", [{ key: "plank", measure: "time", sets: [{ seconds: 60 }] }]), kind: "yoga" });
        const edited = await send(u, "PATCH", `/workouts/${gym._id}`, { kind: "walk" });
        assert.equal(edited.status, 200, edited.text);
        const raw = await api.db().collection("snw_workouts").findOne({ _id: oid(gym._id) });
        assert.deepEqual([raw?.kind, raw?.exercises.map((e: { key: string }) => e.key)], ["walk", ["push_up"]], "the walk still holds its exercises");
        assert.deepEqual((await stats(u)).map((s: { key: string; sessions: number }) => [s.key, s.sessions]), [["plank", 1]]);
        const push = (await history(u, "push_up", "2026-01-01", "2026-12-31")).json.data;
        assert.deepEqual([push.sessions, push.best], [[], null]);
        assert.equal((await history(u, "plank", "2026-01-01", "2026-12-31")).json.data.sessions.length, 1);
        // Back to Gym: counted again, with the sets it kept.
        assert.equal((await send(u, "PATCH", `/workouts/${gym._id}`, { kind: "gym" })).status, 200);
        assert.deepEqual((await stats(u)).map((s: { key: string; sessions: number }) => [s.key, s.sessions]), [["plank", 1], ["push_up", 1]]);
        assert.deepEqual((await history(u, "push_up", "2026-01-01", "2026-12-31")).json.data.best, { reps: 30 });
    });

    it("counts Other workouts too, the third kind the phone offers exercises on", async () => {
        const u = await api.user("stats-other");
        await workout(u, { ...gymOn("2026-11-03", [{ key: "burpee", measure: "reps", sets: [{ reps: 12 }, { reps: 15 }] }]), kind: "other" });
        assert.deepEqual((await stats(u)).map((s: { key: string; sessions: number; best: unknown }) => [s.key, s.sessions, s.best]), [["burpee", 1, { reps: 15 }]]);
        const burpees = (await history(u, "burpee", "2026-01-01", "2026-12-31")).json.data;
        assert.deepEqual([burpees.sessions.map((x: { day: string }) => x.day), burpees.best], [["2026-11-03"], { reps: 15 }]);
    });

    it("never reads another user's workouts", async () => {
        const a = await api.user("stats-a");
        const b = await api.user("stats-b");
        await workout(a, gymOn("2026-07-01", [{ key: "push_up", measure: "reps", sets: [{ reps: 50 }] }]));
        await workout(b, gymOn("2026-07-02", [{ key: "push_up", measure: "reps", sets: [{ reps: 10 }] }]));
        assert.deepEqual((await stats(b)).map((s: { sessions: number; best: unknown }) => [s.sessions, s.best]), [[1, { reps: 10 }]]);
        assert.equal((await api.send("GET", "/exercises/stats")).status, 401);
    });
});

describe("GET /exercises/:key/history", () => {
    it("sessions in the range, newest first, with each one's best and volume; the best over all time", async () => {
        const u = await api.user("hist");
        const w1 = await workout(u, gymOn("2026-03-01", [{ key: "bench_press", measure: "weight", sets: [{ reps: 5, weightG: 70_000 }] }]));
        const w2 = await workout(u, gymOn("2026-06-01", [{ key: "bench_press", measure: "weight", sets: [{ reps: 10, weightG: 40_000 }, { reps: 8, weightG: 50_000 }] }, { key: "plank", measure: "time", sets: [{ seconds: 30 }] }]));
        const w3 = await workout(u, gymOn("2026-06-10", [{ key: "bench_press", measure: "weight", sets: [{ reps: 12, weightG: 0 }] }], 6));
        const w4 = await workout(u, gymOn("2026-06-10", [{ key: "bench_press", measure: "weight", sets: [{ reps: 6, weightG: 55_000 }] }], 14));
        const r = await history(u, "bench_press", "2026-05-01", "2026-06-30");
        assert.equal(r.status, 200, r.text);
        assert.deepEqual(r.json.data, {
            key: "bench_press", name: "Bench press", measure: "weight",
            sessions: [
                { workoutId: w4._id, day: "2026-06-10", at: "2026-06-10T14:00:00.000Z", sets: [{ reps: 6, weightG: 55_000 }], best: { reps: 6, weightG: 55_000 }, volume: 330_000 },
                { workoutId: w3._id, day: "2026-06-10", at: "2026-06-10T06:00:00.000Z", sets: [{ reps: 12, weightG: 0 }], best: { reps: 12, weightG: 0 }, volume: 0 },
                { workoutId: w2._id, day: "2026-06-01", at: "2026-06-01T12:00:00.000Z", sets: [{ reps: 10, weightG: 40_000 }, { reps: 8, weightG: 50_000 }], best: { reps: 8, weightG: 50_000 }, volume: 800_000 },
            ],
            // From March, outside the range.
            best: { reps: 5, weightG: 70_000 }, bestDay: "2026-03-01",
            truncated: false,
        });
        assert.ok(w1);
        const timed = (await history(u, "plank", "2026-01-01", "2026-12-31")).json.data;
        assert.deepEqual([timed.sessions.length, timed.sessions[0].volume, timed.best], [1, 30, { seconds: 30 }]);
        // A list exercise never done: nothing yet.
        assert.deepEqual((await history(u, "deadlift", "2026-01-01", "2026-12-31")).json.data, { key: "deadlift", name: "Deadlift", measure: "weight", sessions: [], best: null, bestDay: null, truncated: false });
        // A range with no session still has the all-time best.
        const empty = (await history(u, "bench_press", "2026-04-01", "2026-04-30")).json.data;
        assert.deepEqual([empty.sessions, empty.best, empty.bestDay], [[], { reps: 5, weightG: 70_000 }, "2026-03-01"]);
        const reps = await workout(u, gymOn("2026-06-11", [{ key: "push_up", measure: "reps", sets: [{ reps: 20 }, { reps: 30, weightG: 10_000 }] }]));
        const pushHistory = (await history(u, "push_up", "2026-06-11", "2026-06-11")).json.data.sessions[0];
        assert.deepEqual([pushHistory.workoutId, pushHistory.best, pushHistory.volume], [reps._id, { reps: 20 }, 20], "added weight is in neither");
    });

    it("caps its range at 1,830 days and refuses bad ones", async () => {
        const u = await api.user("hist-range");
        const from = "2021-01-01";
        assert.equal((await history(u, "push_up", from, addDays(from, 1_829))).status, 200, "1,830 days, both ends counted");
        const cases: [string, string, string][] = [
            [from, addDays(from, 1_830), "Pick at most 1,830 days"],
            ["2026-02-01", "2026-01-31", "The start date is after the end date"],
            ["2026-02-30", "2026-03-01", "That date isn't valid"],
        ];
        for (const [f, t, message] of cases) {
            const r = await history(u, "push_up", f, t);
            assert.deepEqual([r.status, r.json.message], [400, message], `${f}..${t}`);
        }
        assert.equal((await send(u, "GET", "/exercises/push_up/history?from=2026-01-01")).json.message, "End date is required");
        assert.equal((await send(u, "GET", "/exercises/push_up/history")).status, 400);
    });

    it("truncates at 2,000 sessions, keeping the newest", async () => {
        const u = await api.user("hist-many");
        // Raw inserts: 2,001 sessions are more than the per-day cap lets a test post in reasonable time.
        const start = "2023-01-01";
        const docs = Array.from({ length: 2_001 }, (_, i) => {
            const day = addDays(start, Math.floor(i / 2));
            return { userId: oid(u.id), day, at: new Date(`${day}T0${i % 2 ? 8 : 6}:00:00Z`), kind: "gym", sport: null, minutes: 30, effort: "moderate", note: null, clientId: `many-${i}`, exercises: [{ key: "push_up", name: "Push-ups", measure: "reps", bodyweight: true, sets: [{ reps: 1 + (i % 50) }] }], createdAt: new Date(), updatedAt: new Date() };
        });
        await api.db().collection("snw_workouts").insertMany(docs);
        const newest = docs[docs.length - 1].day;
        const all = (await history(u, "push_up", start, newest)).json.data;
        assert.deepEqual([all.sessions.length, all.truncated, all.sessions[0].day, all.sessions[1].day], [2_000, true, newest, addDays(newest, -1)]);
        assert.equal(all.sessions[1999].day, addDays(start, 0), "the oldest dropped: the first day's second session is the last one sent");
        assert.deepEqual(all.best, { reps: 50 });
        assert.equal(all.bestDay, docs[49].day, "the first 50 is the best; later ties keep it");
        const fewer = (await history(u, "push_up", addDays(start, 1), newest)).json.data;
        assert.deepEqual([fewer.sessions.length, fewer.truncated], [1_999, false]);
        const stat = (await stats(u))[0];
        assert.deepEqual([stat.sessions, stat.firstDay, stat.lastDay, stat.best], [2_001, start, newest, { reps: 50 }]);
    });

    it("an own exercise: its current name, still readable once deleted; never another user's", async () => {
        const a = await api.user("hist-own-a");
        const b = await api.user("hist-own-b");
        const key = ownKey();
        await workout(a, gymOn("2026-05-01", [{ key, name: "Ring dips", measure: "reps", bodyweight: true, sets: [{ reps: 8 }] }]));
        await send(a, "PUT", `/my-exercises/${key}`, { name: "Ring dip", measure: "reps", bodyweight: true });
        const mine = (await history(a, key, "2026-01-01", "2026-12-31")).json.data;
        assert.deepEqual([mine.name, mine.sessions.length, mine.sessions[0].sets], ["Ring dip", 1, [{ reps: 8 }]]);
        await send(a, "DELETE", `/my-exercises/${key}`);
        const gone = await history(a, key, "2026-01-01", "2026-12-31");
        assert.deepEqual([gone.status, gone.json.data.name, gone.json.data.sessions.length], [200, "Ring dips", 1]);

        // b doesn't have it and never logged it: 404, nothing of a's.
        const theirs = await history(b, key, "2026-01-01", "2026-12-31");
        assert.deepEqual([theirs.status, theirs.json.code, theirs.json.message], [404, "not_found", "That exercise doesn't exist any more"]);
        // b logs the same library exercise: only b's own session.
        await workout(a, gymOn("2026-05-02", [{ key: "dip", measure: "reps", sets: [{ reps: 30 }] }]));
        await workout(b, gymOn("2026-05-02", [{ key: "dip", measure: "reps", sets: [{ reps: 3 }] }]));
        const dips = (await history(b, "dip", "2026-01-01", "2026-12-31")).json.data;
        assert.deepEqual([dips.sessions.length, dips.best], [1, { reps: 3 }]);

        for (const bad of ["no_such_move", "m:nosuchkey", "Push%20Up", "m:short"]) {
            const r = await send(a, "GET", `/exercises/${bad}/history?from=2026-01-01&to=2026-12-31`);
            assert.deepEqual([r.status, r.json.code], [404, "not_found"], bad);
        }
        assert.equal((await api.send("GET", "/exercises/push_up/history?from=2026-01-01&to=2026-12-31")).status, 401);
    });
});

describe("the highlights' exercise read (SNW-165)", () => {
    const TODAY = "2026-12-03";
    const FROM = addDays(TODAY, -6);
    /** What the read did before SNW-165: every session of the window's keys, read whole. */
    const everySession = async (userId: Types.ObjectId) => {
        const HOLDS = { "exercises.0": { $exists: true }, kind: { $in: ["gym", "yoga", "other"] } };
        const recent = await WorkoutModel.find({ userId, ...HOLDS, day: { $gte: FROM, $lte: TODAY } }, { "exercises.key": 1 }).lean();
        const keys = new Set(recent.flatMap((w) => (w.exercises ?? []).map((e) => e.key)));
        const held = await WorkoutModel.find({ userId, ...HOLDS, "exercises.key": { $in: [...keys] }, day: { $lte: TODAY } }, { day: 1, at: 1, exercises: 1 }).sort({ day: -1, at: -1, _id: -1 }).lean<Held[]>();
        const own = await MyExerciseModel.find({ userId }).lean();
        return buildSessions(held.map((w) => ({ ...w, exercises: (w.exercises ?? []).filter((e) => keys.has(e.key)) })), new Map(own.map((e) => [e.key, e])));
    };

    it("finds the same records as reading every session, from a few grouped rows", async () => {
        const u = await api.user("hl-read");
        const other = await api.user("hl-read-other");
        const own = "m:landdel001";
        const lib = (key: string, sets: unknown[]) => { const e = libraryExercise(key)!; return { key, name: e.name, measure: e.measure, bodyweight: e.bodyweight, sets }; };
        const kg = (k: number, reps = 8) => ({ reps, weightG: k * 1000 });
        const raw = (who: string, day: string, hour: number, exercises: unknown[], kind = "gym") => ({
            userId: oid(who), day, at: new Date(on(day, hour)), kind, sport: null, minutes: 40, effort: "moderate", note: null, clientId: cid(), exercises, createdAt: new Date(), updatedAt: new Date(),
        });
        await api.db().collection("snw_workouts").insertMany([
            // Bench: a set with no weight counts as 0 kg, a session with no sets isn't one, deadlift beside it isn't read.
            raw(u.id, "2026-10-25", 12, [lib("bench_press", [kg(45)]), lib("deadlift", [kg(120)])]),
            raw(u.id, "2026-11-01", 12, [lib("bench_press", [{ reps: 12 }, kg(50)])]),
            raw(u.id, "2026-11-12", 12, [lib("bench_press", [kg(47.5)])]),
            raw(u.id, "2026-11-20", 12, [lib("bench_press", [])]),
            raw(u.id, TODAY, 12, [lib("bench_press", [kg(52.5)])]),
            raw(u.id, "2026-12-05", 12, [lib("bench_press", [kg(100)])]),
            raw(other.id, "2026-11-02", 12, [lib("bench_press", [kg(150)])]),
            // Push-ups: added weight, even a null one, is left out, so 40 and 35 aren't the best to beat.
            raw(u.id, "2026-10-01", 12, [lib("push_up", [{ reps: 20 }])]),
            raw(u.id, "2026-10-20", 12, [lib("push_up", [{ reps: 40, weightG: 10_000 }])]),
            raw(u.id, "2026-11-01", 18, [lib("push_up", [{ reps: 25 }])]),
            raw(u.id, "2026-11-10", 12, [lib("push_up", [{ reps: 35, weightG: null }])]),
            raw(u.id, "2026-11-15", 12, [lib("push_up", [{ reps: 26 }])]),
            raw(u.id, "2026-11-28", 6, [lib("push_up", [{ reps: 30 }])]),
            raw(u.id, "2026-11-28", 14, [lib("push_up", [{ reps: 31 }])]),
            // Plank on Yoga and Other too, the first earlier session exactly 21 days before the record.
            raw(u.id, "2026-11-10", 12, [lib("plank", [{ seconds: 60 }])], "yoga"),
            raw(u.id, "2026-11-17", 12, [lib("plank", [{ seconds: 75 }])], "other"),
            raw(u.id, "2026-11-24", 12, [lib("plank", [{ seconds: 80 }, { seconds: 200, weightG: 5_000 }])]),
            raw(u.id, "2026-12-01", 12, [lib("plank", [{ seconds: 90 }])]),
            raw(u.id, "2026-12-02", 12, [lib("plank", [{ seconds: 85 }])]),
            // Lat pulldown: a Walk's heavier sets aren't counted.
            raw(u.id, "2026-09-30", 12, [lib("lat_pulldown", [kg(200)])], "walk"),
            raw(u.id, "2026-10-01", 18, [lib("lat_pulldown", [kg(40)])]),
            raw(u.id, "2026-10-10", 12, [lib("lat_pulldown", [kg(45)])]),
            raw(u.id, "2026-10-20", 18, [lib("lat_pulldown", [kg(45)])]),
            raw(u.id, "2026-11-30", 12, [lib("lat_pulldown", [kg(50)])]),
            // Dips: a record on the window's first day is in the window, not among the earlier sessions.
            raw(u.id, "2026-10-01", 6, [lib("dip", [{ reps: 10 }])]),
            raw(u.id, "2026-10-10", 6, [lib("dip", [{ reps: 12 }])]),
            raw(u.id, "2026-10-20", 6, [lib("dip", [{ reps: 11 }])]),
            raw(u.id, FROM, 6, [lib("dip", [{ reps: 15 }])]),
            // A deleted own exercise: its newest snapshot's measure; its old timed sessions don't count.
            raw(u.id, "2026-09-01", 12, [{ key: own, name: "Wall hold", measure: "time", bodyweight: true, sets: [{ seconds: 500 }] }]),
            raw(u.id, "2026-10-05", 12, [{ key: own, name: "Wall push", measure: "reps", bodyweight: true, sets: [{ reps: 10 }] }]),
            raw(u.id, "2026-10-15", 12, [{ key: own, name: "Wall push", measure: "reps", bodyweight: true, sets: [{ reps: 12 }] }]),
            raw(u.id, "2026-10-25", 18, [{ key: own, name: "Wall push", measure: "reps", bodyweight: true, sets: [{ reps: 11 }] }]),
            raw(u.id, TODAY, 13, [{ key: own, name: "Wall pushes", measure: "reps", bodyweight: true, sets: [{ reps: 13 }] }]),
        ]);

        const read = await recentExerciseSessions(oid(u.id), FROM, TODAY);
        const records = exerciseBests(read, FROM, TODAY);
        assert.deepEqual(records, exerciseBests(await everySession(oid(u.id)), FROM, TODAY), "the same records as every session read whole");
        assert.deepEqual(records.map((r) => [r.key, r.name, r.day, r.value]), [
            [own, "Wall pushes", TODAY, 13],
            ["bench_press", "Bench press", TODAY, 52_500],
            ["plank", "Plank", "2026-12-01", 90],
            ["lat_pulldown", "Lat pulldown", "2026-11-30", 50_000],
            ["push_up", "Push-ups", "2026-11-28", 31],
            ["dip", "Dips", FROM, 15],
        ]);
        assert.deepEqual(read.map((e) => [e.key, e.sessions.map((s) => s.day), e.earlier]), [
            [own, [TODAY], { top: 12, count: 3, first: "2026-10-05" }],
            ["bench_press", [TODAY], { top: 50_000, count: 3, first: "2026-10-25" }],
            ["plank", ["2026-12-01", "2026-12-02"], { top: 80, count: 3, first: "2026-11-10" }],
            ["lat_pulldown", ["2026-11-30"], { top: 45_000, count: 3, first: "2026-10-01" }],
            ["push_up", ["2026-11-28", "2026-11-28"], { top: 26, count: 3, first: "2026-10-01" }],
            ["dip", [FROM], { top: 12, count: 3, first: "2026-10-01" }],
        ], "only the window's sessions come back whole");

        // Nothing earlier: no summary, and no record below the floor.
        const fresh = await api.user("hl-read-fresh");
        await api.db().collection("snw_workouts").insertOne(raw(fresh.id, TODAY, 12, [lib("bench_press", [kg(60)])]));
        const first = await recentExerciseSessions(oid(fresh.id), FROM, TODAY);
        assert.deepEqual([first.length, first[0].earlier, exerciseBests(first, FROM, TODAY)], [1, undefined, []]);
        assert.deepEqual(await recentExerciseSessions(oid(other.id), FROM, TODAY), [], "no exercise in the window: one read and nothing");
    });
});
