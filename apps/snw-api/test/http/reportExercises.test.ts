import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { useTestApi, type TestUser } from "../harness";
import { resetUserLimits } from "../../src/middleware/rateLimiter";

// GET /export/report?exercises=1 and the size count (SNW-120 batch 6, design 9.4 and 16.3).

const api = useTestApi();
const cid = () => `r-${randomBytes(6).toString("hex")}`;
const ownKey = () => `m:${randomBytes(8).toString("hex").slice(0, 10)}`;
const gym = (at: string, exercises: unknown, kind = "gym") => ({ clientId: cid(), at, kind, minutes: 40, effort: "moderate", exercises });

const send = async (u: TestUser, method: string, path: string, body?: unknown) => { resetUserLimits(u.id); return u.send(method, path, body); };
const workout = async (u: TestUser, body: unknown) => {
    const r = await send(u, "POST", "/workouts", body);
    assert.equal(r.status, 201, r.text);
    return r.json.data.workout;
};
const report = async (u: TestUser, from: string, to: string, q = "&exercises=1") => {
    const r = await send(u, "GET", `/export/report?from=${from}&to=${to}${q}`);
    assert.equal(r.status, 200, r.text);
    return r.json.data;
};
const sizeOf = async (u: TestUser, from: string, to: string) => {
    const r = await send(u, "GET", `/export/report/size?from=${from}&to=${to}`);
    assert.equal(r.status, 200, r.text);
    return r.json.data;
};
const stats = async (u: TestUser) => (await send(u, "GET", "/exercises/stats")).json.data.items as { key: string; name: string; measure: string; sessions: number; best: unknown }[];
const history = async (u: TestUser, key: string, from: string, to: string) =>
    (await send(u, "GET", `/exercises/${encodeURIComponent(key)}/history?from=${from}&to=${to}`)).json.data as { sessions: { sets: unknown[]; volume: number }[] };

/** The stats' own fields of a report row, and of a stats row, to compare the two. */
const statPart = (r: { key: string; name: string; measure: string; sessions: number; best: unknown }) => ({ key: r.key, name: r.name, measure: r.measure, sessions: r.sessions, best: r.best });

// Sessions inside 1 to 31 Oct and around it.
const IN_RANGE = [
    gym("2026-10-02T12:00:00Z", [
        { key: "bench_press", measure: "weight", sets: [{ reps: 10, weightG: 40_000 }, { reps: 8, weightG: 50_000 }] },
        { key: "push_up", measure: "reps", sets: [{ reps: 20 }, { reps: 30, weightG: 10_000 }] },
    ]),
    gym("2026-10-09T12:00:00Z", [
        { key: "bench_press", measure: "weight", sets: [{ reps: 6, weightG: 50_000 }, { reps: 8, weightG: 50_000 }, { reps: 12, weightG: 45_000 }] },
        { key: "plank", measure: "time", sets: [{ seconds: 90, weightG: 20_000 }, { seconds: 75 }] },
    ]),
    gym("2026-10-20T12:00:00Z", [{ key: "bench_press", measure: "weight", sets: [{ reps: 12, weightG: 45_000 }] }, { key: "push_up", measure: "reps", sets: [{ reps: 25 }] }], "other"),
    gym("2026-10-25T12:00:00Z", [{ key: "pull_up", measure: "reps", sets: [{ reps: 5, weightG: 5_000 }] }], "yoga"),
];
const OUTSIDE = [
    gym("2026-09-30T12:00:00Z", [{ key: "bench_press", measure: "weight", sets: [{ reps: 3, weightG: 80_000 }] }, { key: "back_squat", measure: "weight", sets: [{ reps: 5, weightG: 60_000 }] }]),
    gym("2026-11-01T12:00:00Z", [{ key: "push_up", measure: "reps", sets: [{ reps: 60 }] }]),
];

describe("export report: exercises", () => {
    it("exercises=1 gives GET /exercises/stats's rows over the range, most sessions first, with their sets and volume", async () => {
        const u = await api.user("rex");
        for (const b of [...OUTSIDE, ...IN_RANGE]) await workout(u, b);
        // The same sessions in the range, and nothing else, logged by a second account: its stats are the range's.
        const twin = await api.user("rex-twin");
        for (const b of IN_RANGE) await workout(twin, { ...b, clientId: cid() });

        const plain = await report(u, "2026-10-01", "2026-10-31", "");
        assert.equal(plain.exercises, undefined, "only when asked");
        const r = await report(u, "2026-10-01", "2026-10-31");
        const { exercises, ...rest } = r;
        assert.deepEqual(rest, plain, "the rest of the reply is what it was");
        assert.deepEqual(exercises.map(statPart), (await stats(twin)).map(statPart).sort((a, b) => b.sessions - a.sessions));
        assert.deepEqual(exercises, [
            { key: "bench_press", name: "Bench press", measure: "weight", sessions: 3, sets: 6, best: { reps: 8, weightG: 50_000 }, volume: 2_580_000 },
            { key: "push_up", name: "Push-ups", measure: "reps", sessions: 2, sets: 3, best: { reps: 25 }, volume: 45 },
            // Every set with added weight: no best, no volume, but the sets count.
            { key: "pull_up", name: "Pull-ups", measure: "reps", sessions: 1, sets: 1, best: null, volume: 0 },
            { key: "plank", name: "Plank", measure: "time", sessions: 1, sets: 2, best: { seconds: 75 }, volume: 75 },
        ]);
        // Sets and volume are each session's, as GET /exercises/:key/history gives them for the range.
        for (const row of exercises) {
            const h = await history(u, row.key, "2026-10-01", "2026-10-31");
            assert.equal(row.sets, h.sessions.reduce((n, s) => n + s.sets.length, 0), row.key);
            assert.equal(row.volume, h.sessions.reduce((n, s) => n + s.volume, 0), row.key);
        }
        // Over every day the account has, the rows are the stats themselves.
        const all = await report(u, "2026-09-01", "2026-11-30");
        assert.deepEqual(all.exercises.map(statPart), (await stats(u)).map(statPart).sort((a, b) => b.sessions - a.sessions));
        assert.equal((await sizeOf(u, "2026-10-01", "2026-10-31")).exercises, 4, "the size counts the table's rows");
        assert.equal((await sizeOf(u, "2026-09-01", "2026-11-30")).exercises, 5);
    });

    it("a range with no exercise has an empty table and a count of 0", async () => {
        const u = await api.user("rex-none");
        await workout(u, { clientId: cid(), at: "2026-10-05T12:00:00Z", kind: "run", minutes: 30, effort: "moderate" });
        await workout(u, gym("2026-10-06T12:00:00Z", undefined));
        await workout(u, gym("2026-09-30T12:00:00Z", [{ key: "push_up", measure: "reps", sets: [{ reps: 20 }] }]));
        assert.deepEqual((await report(u, "2026-10-01", "2026-10-31")).exercises, []);
        assert.equal((await sizeOf(u, "2026-10-01", "2026-10-31")).exercises, 0);
        assert.equal((await sizeOf(u, "2026-09-30", "2026-10-31")).exercises, 1);
    });

    it("exercises kept on a workout edited to a walk aren't counted, as the stats don't count them (SNW-135)", async () => {
        const u = await api.user("rex-walk");
        const w = await workout(u, gym("2026-10-05T12:00:00Z", [{ key: "push_up", measure: "reps", sets: [{ reps: 20 }] }]));
        assert.equal((await send(u, "PATCH", `/workouts/${w._id}`, { kind: "walk" })).status, 200);
        assert.deepEqual(await stats(u), []);
        assert.deepEqual((await report(u, "2026-10-01", "2026-10-31")).exercises, []);
        assert.equal((await sizeOf(u, "2026-10-01", "2026-10-31")).exercises, 0, "so the switch stays hidden");
    });

    it("an own exercise has its current name, and one deleted since the name of its newest workout, as the stats", async () => {
        const u = await api.user("rex-own");
        const kept = ownKey();
        const gone = ownKey();
        await workout(u, gym("2026-10-03T12:00:00Z", [{ key: kept, name: "Towel rows", measure: "reps", bodyweight: true, sets: [{ reps: 10 }] }, { key: gone, name: "Ring dips", measure: "reps", bodyweight: true, sets: [{ reps: 6 }] }]));
        await send(u, "PUT", `/my-exercises/${kept}`, { name: "Towel row", measure: "reps", bodyweight: true });
        await send(u, "PUT", `/my-exercises/${gone}`, { name: "Ring dip", measure: "reps", bodyweight: true });
        await workout(u, gym("2026-10-12T12:00:00Z", [{ key: kept, measure: "reps", sets: [{ reps: 12 }] }]));
        // After the range: the deleted one's newest workout holds its last name.
        await workout(u, gym("2026-11-10T12:00:00Z", [{ key: gone, measure: "reps", sets: [{ reps: 8 }] }]));
        await send(u, "PUT", `/my-exercises/${kept}`, { name: "Door rows", measure: "reps", bodyweight: true });
        assert.equal((await send(u, "DELETE", `/my-exercises/${gone}`)).status, 204);

        const rows = (await report(u, "2026-10-01", "2026-10-31")).exercises;
        assert.deepEqual(rows.map((r: { key: string; name: string; sessions: number; best: unknown }) => [r.key, r.name, r.sessions, r.best]), [[kept, "Door rows", 2, { reps: 12 }], [gone, "Ring dip", 1, { reps: 6 }]]);
        const byKey = new Map((await stats(u)).map((s) => [s.key, s.name]));
        for (const r of rows) assert.equal(r.name, byKey.get(r.key), r.key);
        const raw = (await send(u, "GET", "/workouts?from=2026-10-01&to=2026-10-31")).json.data.items.flatMap((w: { exercises: { name: string }[] }) => w.exercises.map((e) => e.name));
        assert.deepEqual(raw.sort(), ["Ring dips", "Towel row", "Towel rows"], "the workouts keep the names they were saved with");
    });

    it("the range is the account's days: a workout half an hour either side of midnight in Asia/Kolkata", async () => {
        const u = await api.user("rex-zone");
        const push = (at: string, reps: number) => gym(at, [{ key: "push_up", measure: "reps", sets: [{ reps }] }]);
        await workout(u, push("2026-11-30T18:00:00Z", 11)); // 30 Nov, 11:30 pm IST: out
        await workout(u, push("2026-11-30T19:00:00Z", 12)); // 1 Dec, 12:30 am IST: in
        await workout(u, push("2026-12-10T18:00:00Z", 13)); // 10 Dec, 11:30 pm IST: in
        await workout(u, push("2026-12-10T19:00:00Z", 14)); // 11 Dec, 12:30 am IST: out
        const want = [{ key: "push_up", name: "Push-ups", measure: "reps", sessions: 2, sets: 2, best: { reps: 13 }, volume: 25 }];
        assert.deepEqual((await report(u, "2026-12-01", "2026-12-10")).exercises, want);
        // A later change of zone moves no saved workout's day.
        assert.equal((await send(u, "PATCH", "/me", { timeZone: "Europe/London" })).status, 200);
        assert.deepEqual((await report(u, "2026-12-01", "2026-12-10")).exercises, want);
        assert.equal((await sizeOf(u, "2026-12-01", "2026-12-10")).exercises, 1);
        assert.equal((await sizeOf(u, "2026-12-11", "2026-12-11")).exercises, 1);
    });

    it("never another account's, and refuses a bad flag", async () => {
        const u = await api.user("rex-mine");
        const other = await api.user("rex-other");
        await workout(other, gym("2026-10-05T12:00:00Z", [{ key: "push_up", measure: "reps", sets: [{ reps: 20 }] }]));
        const r = await send(u, "GET", "/export/report?from=2026-10-01&to=2026-10-31&exercises=1");
        assert.deepEqual(r.json.data.exercises, []);
        assert.equal((await sizeOf(u, "2026-10-01", "2026-10-31")).exercises, 0);
        assert.equal((await send(u, "GET", "/export/report?from=2026-10-01&to=2026-10-31&exercises=yes")).status, 400);
    });
});
