import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { PASSWORD, client, consentBody, useTestApi, type TestUser } from "../harness";
import { snwConnection } from "../../src/config/db";
import { ERASED_COLLECTIONS, KEPT_COLLECTIONS, eraseUser } from "../../src/services/eraseService";
import { AUTH_MESSAGES } from "../../src/middleware/authMiddleware";
import { CONSENT_MESSAGE } from "../../src/middleware/requireConsent";
import Session from "../../src/models/Session";
import { rotateSession, type RotateResult } from "../../src/services/sessionService";

const api = useTestApi();
const oid = (id: string) => new Types.ObjectId(id);

/**
 * Runs `during` once, right before the next `Session.deleteMany`: a refresh from another phone
 * that lands while a sign-out-everywhere (close, change password) is in flight. Deterministic:
 * the refresh always runs at that point, no timing involved.
 */
const beforeNextSessionWipe = (during: () => Promise<void>): void => {
    const original = Session.deleteMany;
    const patched = async function (this: unknown, ...args: unknown[]) {
        Session.deleteMany = original;
        await during();
        return (original as (...a: unknown[]) => unknown).apply(Session, args);
    };
    Session.deleteMany = patched as unknown as typeof Session.deleteMany;
};

/** Refreshes `refreshToken` straight through the service, as POST /auth/refresh does. */
const refreshInto = (refreshToken: string, out: { result?: RotateResult }) => async () => {
    out.result = await rotateSession(refreshToken);
};

describe("PATCH /me", () => {
    it("changes name, zone and the model switch, and nothing else", async () => {
        const u = await api.user("patch");
        const r = await u.send("PATCH", "/me", { name: "Ravi", timeZone: "Europe/London", useModel: false });
        assert.equal(r.status, 200, r.text);
        assert.deepEqual([r.json.data.user.name, r.json.data.user.timeZone, r.json.data.user.useModel], ["Ravi", "Europe/London", false]);
        assert.equal((await u.send("PATCH", "/me", { name: null })).json.data.user.name, null);
        assert.equal((await u.send("PATCH", "/me", { timeZone: "Nowhere/Else" })).status, 400);
        const email = await u.send("PATCH", "/me", { email: "new@example.test" });
        assert.deepEqual([email.status, email.json.code], [400, "invalid_input"]);
        const consent = await u.send("PATCH", "/me", { consent: { noticeVersion: 9, adult: true } });
        assert.equal(consent.status, 400);
    });

    it("replays a repeated Idempotency-Key and refuses one reused with another body", async () => {
        const u = await api.user("idem");
        const first = await u.send("PATCH", "/me", { name: "Meera" }, { "Idempotency-Key": "k-1" });
        const again = await u.send("PATCH", "/me", { name: "Meera" }, { "Idempotency-Key": "k-1" });
        assert.equal(again.status, 200);
        assert.equal(again.headers.get("idempotent-replayed"), "true");
        assert.equal(again.text, first.text);
        const other = await u.send("PATCH", "/me", { name: "Someone else" }, { "Idempotency-Key": "k-1" });
        assert.deepEqual([other.status, other.json.code], [422, "idempotency_mismatch"]);
        const bad = await u.send("PATCH", "/me", { name: "x" }, { "Idempotency-Key": "has spaces" });
        assert.deepEqual([bad.status, bad.json.code], [400, "invalid_input"]);
        // Keys are per user: another user's same key is a fresh request.
        const v = await api.user("idem2");
        const theirs = await v.send("PATCH", "/me", { name: "Vikram" }, { "Idempotency-Key": "k-1" });
        assert.deepEqual([theirs.status, theirs.json.data.user.name, theirs.headers.get("idempotent-replayed")], [200, "Vikram", null]);
    });
});

describe("consent", () => {
    it("holds data routes behind a newer notice until the person agrees again", async () => {
        const u = await api.user("notice");
        // No route can lower a notice version; set it as an older sign-up would have it.
        await api.db().collection("snw_users").updateOne({ _id: oid(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        const me = await u.send("GET", "/me");
        assert.deepEqual([me.status, me.json.data.user.consent.noticeVersion], [200, 0]);
        const blocked = await u.send("PATCH", "/me", { name: "x" });
        assert.deepEqual([blocked.status, blocked.json.code, blocked.json.message], [403, "consent_update_required", CONSENT_MESSAGE]);
        const login = await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD });
        assert.equal(login.json.data.consentCurrent, false);
        api.resetLimits();
        assert.equal((await u.send("PUT", "/consent", { noticeVersion: 0, adult: true, agree: true })).status, 400);
        assert.equal((await u.send("PUT", "/consent", { ...consentBody, agree: false })).status, 400);
        const agreed = await u.send("PUT", "/consent", consentBody);
        assert.equal(agreed.status, 200, agreed.text);
        assert.equal(agreed.json.data.consent.noticeVersion, 1);
        assert.equal((await u.send("PATCH", "/me", { name: "Back" })).status, 200);
        const logs = await api.db().collection("snw_consentlogs").find({ userId: oid(u.id) }).sort({ at: 1 }).toArray();
        assert.deepEqual(logs.map((l) => l.action), ["given", "updated"]);
    });

    it("keeps GET /export open while a newer notice waits, and still needs sign-in", async () => {
        const u = await api.user("notice-export");
        await u.send("PUT", "/water/2026-12-20", { glasses: 6 });
        await api.db().collection("snw_users").updateOne({ _id: oid(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        assert.equal((await u.send("GET", "/day?date=2026-12-20")).json.code, "consent_update_required", "other data routes stay held");
        const json = await u.send("GET", "/export");
        assert.equal(json.status, 200, json.text);
        assert.equal(json.json.user.email, u.email);
        assert.equal(json.json.water.length, 1);
        assert.equal((await u.send("GET", "/export?format=csv")).status, 200);
        // No consent at all can't happen: sign-up refuses without it, so the only way in is a token.
        assert.equal((await api.send("GET", "/export")).status, 401);
    });
});

describe("change password", () => {
    it("needs the current password, then signs out every other phone and every old token", async () => {
        const u = await api.user("pw");
        const phone2 = await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD });
        api.resetLimits();
        const wrong = await u.send("POST", "/auth/change-password", { currentPassword: "not-it-123", newPassword: "brand-new-pass" });
        assert.deepEqual([wrong.status, wrong.json.code], [400, "wrong_password"]);
        api.resetLimits();
        const short = await u.send("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "short" });
        assert.equal(short.status, 400);
        api.resetLimits();
        const r = await u.send("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "brand-new-pass" });
        assert.equal(r.status, 200, r.text);
        api.resetLimits();
        assert.equal((await u.send("GET", "/me")).status, 401, "old access token");
        assert.equal((await client(api.base, () => phone2.json.data.accessToken)("GET", "/me")).status, 401, "other phone's access token");
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken })).status, 401, "old refresh token");
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: phone2.json.data.refreshToken })).status, 401, "other phone's refresh token");
        assert.equal((await client(api.base, () => r.json.data.accessToken)("GET", "/me")).status, 200, "the new pair");
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: r.json.data.refreshToken })).status, 200);
        assert.equal((await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD })).status, 401);
        assert.equal((await api.send("POST", "/auth/login", { email: u.email, password: "brand-new-pass" })).status, 200);
        api.resetLimits();
        assert.equal((await api.send("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "x".repeat(10) })).status, 401, "no token");
        api.resetLimits();
    });

    it("a refresh from another phone that lands during the change is signed out too", async () => {
        const u = await api.user("pw-race");
        const phone2 = await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD });
        api.resetLimits();
        const raced: { result?: RotateResult } = {};
        beforeNextSessionWipe(refreshInto(phone2.json.data.refreshToken, raced));
        const r = await u.send("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "brand-new-pass" });
        assert.equal(r.status, 200, r.text);
        api.resetLimits();
        assert.ok(raced.result?.ok, "the refresh won the race");
        const pair = raced.result.ok ? raced.result.pair : { accessToken: "", refreshToken: "" };
        assert.equal((await client(api.base, () => pair.accessToken)("GET", "/me")).status, 401, "its access token falls before the cutoff");
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: pair.refreshToken })).status, 401, "its session is gone");
        assert.equal((await client(api.base, () => r.json.data.accessToken)("GET", "/me")).status, 200, "the changing phone keeps its new pair");
        api.resetLimits();
    });
});

describe("DELETE /me and eraseUser", () => {
    /** One row of every kind for this user. Raw inserts: the meal, workout, weight and water routes come in later steps. */
    const seed = async (u: TestUser) => {
        const userId = oid(u.id);
        const db = api.db();
        const at = new Date();
        await db.collection("snw_meals").insertMany([{ userId, day: "2026-12-28", kcal: 420, clientId: "seed-meal-1" }, { userId, day: "2026-12-27", kcal: 610, clientId: "seed-meal-2" }]);
        await db.collection("snw_usualmeals").insertOne({ userId, name: "Usual breakfast" });
        await db.collection("snw_myfoods").insertOne({ userId, key: "poha" });
        await db.collection("snw_myexercises").insertOne({ userId, key: "m:seedseed01", name: "Seed move", nameKey: "seed move", measure: "reps", bodyweight: true });
        await db.collection("snw_routines").insertOne({ userId, name: "Push day", kind: "gym", exercises: [], uses: 0, lastUsedAt: null });
        await db.collection("snw_workouts").insertOne({ userId, day: "2026-12-28", minutes: 45, clientId: "seed-workout-1" });
        await db.collection("snw_weights").insertOne({ userId, day: "2026-12-28", weightG: 70000 });
        await db.collection("snw_days").insertOne({ userId, day: "2026-12-28", waterGlasses: 5 });
        await db.collection("snw_feedback").insertOne({ userId, ref: `seed-${u.id}`, kind: "idea", title: "Seed idea", status: "received" });
        await db.collection("snw_requestlogs").insertOne({ userId, route: "GET /snw/api/v1/day", createdAt: at });
        await u.send("PATCH", "/me", { name: "Keyed" }, { "Idempotency-Key": `seed-${u.id}` });
    };
    const counts = async (id: string) => {
        const out: Record<string, number> = {};
        for (const c of [...Object.values(ERASED_COLLECTIONS), ...KEPT_COLLECTIONS]) out[c] = await api.db().collection(c).countDocuments({ userId: oid(id) });
        out.users = await api.db().collection("snw_users").countDocuments({ _id: oid(id) });
        return out;
    };
    /** The same, without the request log, which grows with every request. */
    const dataCounts = async (id: string) => {
        const { snw_requestlogs: _logs, ...rest } = await counts(id);
        return rest;
    };

    it("DELETE /me closes the account and keeps its data; every old token is refused; signing in again reopens it", async () => {
        const A_PASS = "a-own-pass-77";
        const a = await api.user("close-a", { password: A_PASS });
        const b = await api.user("close-b");
        await api.send("POST", "/auth/login", { email: a.email, password: A_PASS });
        api.resetLimits();
        await seed(a);
        await seed(b);
        const beforeA = await dataCounts(a.id);
        const beforeB = await dataCounts(b.id);
        assert.equal(beforeA.snw_sessions, 2);
        const closedAt = async () => (await api.db().collection("snw_users").findOne({ _id: oid(a.id) }))?.deactivatedAt ?? null;

        const wrong = await a.send("DELETE", "/me", { password: "not-the-one" });
        assert.deepEqual([wrong.status, wrong.json.code], [400, "wrong_password"]);
        assert.equal(await closedAt(), null, "a wrong password closes nothing");
        api.resetLimits();
        assert.equal((await a.send("DELETE", "/me", { password: A_PASS, userId: b.id })).status, 400, "no way to name another user");
        api.resetLimits();
        assert.equal((await a.send("DELETE", "/me", {})).status, 400);
        api.resetLimits();
        assert.equal((await api.send("DELETE", "/me", { password: A_PASS })).status, 401);
        api.resetLimits();
        assert.equal((await client(api.base, () => b.accessToken)("DELETE", "/me", { password: A_PASS })).status, 400, "b's token with a's password");
        api.resetLimits();

        const r = await a.send("DELETE", "/me", { password: A_PASS });
        assert.equal(r.status, 204, r.text);
        api.resetLimits();
        assert.ok(await closedAt() instanceof Date);
        assert.deepEqual(await dataCounts(a.id), { ...beforeA, snw_sessions: 0 }, "every row kept; only the sessions go");
        assert.deepEqual(await dataCounts(b.id), beforeB, "the other user is untouched");
        assert.equal((await b.send("GET", "/me")).status, 200);

        const me = await a.send("GET", "/me");
        assert.deepEqual([me.status, me.json.code, me.json.message], [401, "unauthenticated", AUTH_MESSAGES.closed]);
        assert.equal((await a.send("GET", "/day?date=2026-12-28")).status, 401);
        assert.equal((await a.send("DELETE", "/me", { password: A_PASS })).status, 401, "closing twice");
        api.resetLimits();
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: a.refreshToken })).status, 401, "old refresh token");
        const again = await api.send("POST", "/auth/register", { email: a.email, password: PASSWORD, timeZone: "UTC", consent: consentBody });
        assert.deepEqual([again.status, again.json.code], [409, "duplicate"], "the email still belongs to the closed account");
        api.resetLimits();

        const login = await api.send("POST", "/auth/login", { email: a.email, password: A_PASS });
        assert.equal(login.status, 200, login.text);
        assert.equal(login.json.data.user._id, a.id, "the same account, reopened");
        api.resetLimits();
        assert.equal(await closedAt(), null);
        const fresh = client(api.base, () => login.json.data.accessToken);
        assert.equal((await fresh("GET", "/me")).json.data.user.name, "Keyed");
        assert.deepEqual(await dataCounts(a.id), { ...beforeA, snw_sessions: 1 }, "everything back, one new session");
        const old = await a.send("GET", "/me");
        assert.deepEqual([old.status, old.json.message], [401, AUTH_MESSAGES.sessionEnded], "an access token from before the close stays dead");
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: a.refreshToken })).status, 401, "so does the old refresh token");
        const logs = await api.db().collection("snw_consentlogs").find({ userId: oid(a.id) }).toArray();
        assert.deepEqual(logs.map((l) => l.action), ["given"], "closing is not an erase");
        api.resetLimits();
    });

    it("DELETE /me: a refresh that lands during the close gets a token that stays dead after the reopen", async () => {
        const A_PASS = "a-own-pass-78";
        const a = await api.user("close-race", { password: A_PASS });
        const raced: { result?: RotateResult } = {};
        beforeNextSessionWipe(refreshInto(a.refreshToken, raced));
        const r = await a.send("DELETE", "/me", { password: A_PASS });
        assert.equal(r.status, 204, r.text);
        api.resetLimits();
        assert.ok(raced.result?.ok, "the refresh won the race");
        const pair = raced.result.ok ? raced.result.pair : { accessToken: "", refreshToken: "" };
        const raceToken = client(api.base, () => pair.accessToken);
        assert.equal((await raceToken("GET", "/me")).json.message, AUTH_MESSAGES.closed, "refused while closed");

        const login = await api.send("POST", "/auth/login", { email: a.email, password: A_PASS });
        assert.equal(login.status, 200, login.text);
        api.resetLimits();
        const after = await raceToken("GET", "/me");
        assert.deepEqual([after.status, after.json.message], [401, AUTH_MESSAGES.sessionEnded], "still refused after the reopen");
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: pair.refreshToken })).status, 401, "its session is gone");
        api.resetLimits();
    });

    it("a refresh on a closed account is refused even if its session were still there", async () => {
        const u = await api.user("closed-refresh");
        await api.db().collection("snw_users").updateOne({ _id: oid(u.id) }, { $set: { deactivatedAt: new Date() } });
        assert.deepEqual(await rotateSession(u.refreshToken), { ok: false, reused: false });
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken })).status, 401);
        api.resetLimits();
    });

    it("DELETE /me works while a newer notice waits, so leaving is never blocked", async () => {
        const u = await api.user("leave");
        await api.db().collection("snw_users").updateOne({ _id: oid(u.id) }, { $set: { "consent.noticeVersion": 0 } });
        const r = await u.send("DELETE", "/me", { password: PASSWORD });
        assert.equal(r.status, 204);
        api.resetLimits();
    });

    // eraseUser is for the dev seed and an erase asked for by email; no route calls it.
    it("eraseUser erases every Snack n Sweat collection of that user, keeps the consent proof, and leaves another user alone", async () => {
        const a = await api.user("erase-a");
        const b = await api.user("erase-b");
        await seed(a);
        await seed(b);
        const before = await dataCounts(b.id);

        const r = await eraseUser(oid(a.id));
        assert.deepEqual(r, { erased: { meals: 2, usualMeals: 1, myFoods: 1, workouts: 1, myExercises: 1, routines: 1, weights: 1, days: 1, sessions: 1, idempotencyRecords: 1, reports: 1 } });
        const after = await counts(a.id);
        for (const c of Object.values(ERASED_COLLECTIONS)) assert.equal(after[c], 0, c);
        assert.equal(after.users, 0);
        assert.ok(after.snw_requestlogs >= 1, "access log kept");
        const logs = await api.db().collection("snw_consentlogs").find({ userId: oid(a.id) }).sort({ _id: 1 }).toArray();
        assert.deepEqual(logs.map((l) => l.action), ["given", "withdrawn", "erased"]);
        for (const l of logs) assert.deepEqual(Object.keys(l).sort(), ["_id", "action", "at", "counts", "noticeVersion", "userId"]);
        assert.deepEqual(logs[2].counts, r.erased);
        assert.deepEqual(await dataCounts(b.id), before, "the other user is untouched");
        assert.equal((await a.send("GET", "/me")).status, 401);
        api.resetLimits();
    });

    it("covers every collection that holds a user id", () => {
        const listed = new Set<string>([...Object.values(ERASED_COLLECTIONS), ...KEPT_COLLECTIONS]);
        for (const name of snwConnection.modelNames()) {
            const model = snwConnection.model(name);
            if (model.schema.path("userId")) assert.ok(listed.has(model.collection.collectionName), `${name} (${model.collection.collectionName}) is in neither ERASED_COLLECTIONS nor KEPT_COLLECTIONS`);
        }
    });
});
