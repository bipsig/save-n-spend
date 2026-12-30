import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { useTestApi, type TestUser } from "../harness";
import { ACTIVITY_TABLE, activityFor, burnedKcal } from "../../src/services/activities";

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);
const cid = () => `w-${randomBytes(6).toString("hex")}`;
/** 20 Dec 2026, 18:00 in Kolkata. */
const evening = "2026-12-20T12:30:00.000Z";
const workout = (extra: Record<string, unknown> = {}) => ({ clientId: cid(), at: evening, kind: "sport", sport: "badminton", minutes: 45, effort: "easy", ...extra });

/** A weight straight in: the weight route is SNW-10, the next step. */
const weigh = (u: TestUser, day: string, weightG: number) =>
    api.db().collection("snw_weights").insertOne({ userId: oid(u.id), day, weightG, at: new Date() });

describe("the activity table", () => {
    it("has one Compendium activity per kind, sport and effort, and none for Other", () => {
        const kinds = ["walk", "run", "cycle", "gym", "yoga", "swim"] as const;
        const sports = ["badminton", "cricket", "football", "tennis", "table_tennis", "basketball", "volleyball"] as const;
        for (const effort of ["easy", "moderate", "hard"] as const) {
            for (const k of kinds) assert.ok(activityFor(k, null, effort), `${k} ${effort}`);
            for (const s of sports) assert.ok(activityFor("sport", s, effort), `${s} ${effort}`);
            assert.equal(activityFor("other", null, effort), null);
            assert.equal(activityFor("sport", null, effort), null);
        }
        assert.equal(ACTIVITY_TABLE.activities.filter((a) => !a.variant).length, (kinds.length + sports.length) * 3);
        assert.equal(ACTIVITY_TABLE.activities.filter((a) => a.variant).length, 3);
        for (const a of ACTIVITY_TABLE.activities) {
            assert.match(a.code, /^\d{5}$/);
            assert.ok(Number.isInteger(a.met10) && a.met10 >= 10 && a.met10 <= 200, a.code);
            assert.ok(a.description.length > 3);
        }
        // A 0.2.0 phone takes the first row for a kind, sport and effort: it must be the plain one.
        for (const a of ACTIVITY_TABLE.activities) {
            const first = ACTIVITY_TABLE.activities.find((b) => b.kind === a.kind && b.sport === a.sport && b.effort === a.effort)!;
            assert.equal(first.variant, undefined, `${a.kind} ${a.sport} ${a.effort}`);
        }
        assert.deepEqual((["easy", "moderate", "hard"] as const).map((e) => [activityFor("gym", null, e, "bodyweight")!.code, activityFor("gym", null, e, "bodyweight")!.met10]), [["02024", 28], ["02022", 38], ["02020", 75]]);
        // Where one Compendium activity covers every effort, it is the same row, never an in-between value.
        assert.deepEqual(new Set(["easy", "moderate", "hard"].map((e) => activityFor("sport", "cricket", e as "easy")!.code)), new Set(["15150"]));
    });

    it("works out 45 min of social badminton at 71.4 kg as about 290 kcal", () => {
        assert.equal(burnedKcal(55, 71_400, 45), 290);
        assert.equal(burnedKcal(110, 80_000, 30), 440);
        assert.equal(burnedKcal(23, 50_000, 1), 0);
    });

    it("serves the table by ETag", async () => {
        const u = await api.user("table");
        const r = await u.send("GET", "/activities");
        assert.equal(r.status, 200);
        assert.equal(r.headers.get("etag"), '"activities-v2"');
        assert.match(r.headers.get("cache-control") ?? "", /private, max-age=86400/);
        assert.equal(r.json.data.activities.length, ACTIVITY_TABLE.activities.length);
        const again = await u.send("GET", "/activities", undefined, { "If-None-Match": '"activities-v2"' });
        assert.deepEqual([again.status, again.text], [304, ""]);
        assert.equal((await api.send("GET", "/activities")).status, 401);
    });
});

describe("workouts", () => {
    it("estimates from the latest weight on or before the day, and none without a weight", async () => {
        const u = await api.user("burn");
        const none = await u.send("POST", "/workouts", workout());
        assert.equal(none.status, 201, none.text);
        const w0 = none.json.data.workout;
        assert.deepEqual([w0.day, w0.activityCode, w0.met10, w0.weightGUsed, w0.kcalBurned], ["2026-12-20", "15030", 55, null, null]);

        await weigh(u, "2026-12-21", 90_000);
        assert.equal((await u.send("POST", "/workouts", workout())).json.data.workout.kcalBurned, null, "a weight after the day is not used");
        await weigh(u, "2026-08-12", 71_400);
        const old = (await u.send("POST", "/workouts", workout())).json.data.workout;
        assert.deepEqual([old.weightGUsed, old.weightDayUsed, old.kcalBurned], [71_400, "2026-08-12", 290], "an old weight is still used, and its day is given");
        await weigh(u, "2026-12-20", 70_000);
        const same = (await u.send("POST", "/workouts", workout({ effort: "hard" }))).json.data.workout;
        assert.deepEqual([same.activityCode, same.weightGUsed, same.kcalBurned], ["15025", 70_000, 470]);
    });

    it("keeps a saved estimate when a later weight arrives, and works it out again on edit", async () => {
        const u = await api.user("keep");
        await weigh(u, "2026-12-01", 60_000);
        const w = (await u.send("POST", "/workouts", workout({ kind: "run", sport: null, effort: "moderate", minutes: 30 }))).json.data.workout;
        assert.equal(w.kcalBurned, 280);
        await weigh(u, "2026-12-15", 80_000);
        const list = await u.send("GET", "/workouts?from=2026-12-01&to=2026-12-31");
        assert.equal(list.json.data.items[0].kcalBurned, 280, "not quietly rewritten");
        const edited = await u.send("PATCH", `/workouts/${w._id}`, { minutes: 60 });
        assert.deepEqual([edited.status, edited.json.data.workout.weightGUsed, edited.json.data.workout.kcalBurned], [200, 80_000, 740]);
        const other = await u.send("PATCH", `/workouts/${w._id}`, { kind: "other" });
        assert.deepEqual([other.json.data.workout.sport, other.json.data.workout.activityCode, other.json.data.workout.kcalBurned], [null, null, null]);
        const sport = await u.send("PATCH", `/workouts/${w._id}`, { kind: "sport", sport: "cricket" });
        assert.deepEqual([sport.json.data.workout.activityCode, sport.json.data.workout.kcalBurned], ["15150", 380]);
        const moved = await u.send("PATCH", `/workouts/${w._id}`, { at: "2026-12-10T05:00:00Z", effort: "hard" });
        assert.deepEqual([moved.json.data.workout.day, moved.json.data.workout.weightGUsed], ["2026-12-10", 60_000], "a new day picks that day's weight");
        assert.equal(moved.json.data.workout.clientId, w.clientId);
    });

    it("checks the kind and sport together, and refuses an estimate sent by the app", async () => {
        const u = await api.user("rules");
        const cases: [Record<string, unknown>, number, string][] = [
            [workout({ sport: undefined }), 400, "Pick the sport"],
            [workout({ sport: null }), 400, "Pick the sport"],
            [workout({ kind: "walk" }), 400, "A sport goes only with the Sport kind"],
            [workout({ sport: "chess" }), 400, "Sport isn't one of the options"],
            [workout({ minutes: 0 }), 400, "Minutes is too small"],
            [workout({ minutes: 601 }), 400, "A workout can be at most 600 minutes"],
            [workout({ note: "x".repeat(141) }), 400, "A note can be at most 140 characters"],
            [workout({ kcalBurned: 500 }), 400, "This request had something the server didn't expect. Please update the app"],
            [workout({ met10: 200 }), 400, "This request had something the server didn't expect. Please update the app"],
            [workout({ at: new Date(Date.now() + 3 * 86_400_000).toISOString() }), 400, "That's more than a day ahead"],
        ];
        for (const [body, status, message] of cases) {
            const r = await u.send("POST", "/workouts", body);
            assert.deepEqual([r.status, r.json.message], [status, message], message);
        }
        const walk = await u.send("POST", "/workouts", workout({ kind: "walk", sport: null, note: "Evening walk" }));
        assert.deepEqual([walk.status, walk.json.data.workout.activityCode, walk.json.data.workout.note], [201, "17170", "Evening walk"]);
        const w = walk.json.data.workout;
        assert.equal((await u.send("PATCH", `/workouts/${w._id}`, { sport: "tennis" })).status, 400);
        const dupe = await u.send("POST", "/workouts", { ...workout({ kind: "walk", sport: null }), clientId: w.clientId });
        assert.deepEqual([dupe.status, dupe.json.code], [409, "duplicate"]);
    });

    it("caps workouts at 20 a day and keeps them the user's own", async () => {
        const u = await api.user("cap");
        const other = await api.user("cap-other");
        // Twenty rows straight in, to stay under the per-user write limit.
        await api.db().collection("snw_workouts").insertMany(Array.from({ length: 20 }, (_, i) => ({ userId: oid(u.id), day: "2026-12-20", clientId: `seed-${i}-xxxx`, minutes: 10 })));
        const r = await u.send("POST", "/workouts", workout());
        assert.deepEqual([r.status, r.json.code, r.json.message], [409, "limit_reached", "You can log up to 20 workouts a day"]);
        const theirs = (await other.send("POST", "/workouts", workout())).json.data.workout;
        assert.equal((await u.send("PATCH", `/workouts/${theirs._id}`, { minutes: 5 })).status, 404);
        assert.equal((await u.send("DELETE", `/workouts/${theirs._id}`)).status, 404);
        assert.equal((await other.send("GET", "/workouts?from=2026-12-20&to=2026-12-20")).json.data.items[0].minutes, 45);
        assert.equal((await other.send("DELETE", `/workouts/${theirs._id}`)).status, 204);
    });
});
