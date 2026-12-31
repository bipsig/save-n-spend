import test, { before } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import Session from "../../src/models/Session";
import { MESSAGES } from "../../src/utils/messages";
import { PASSWORD, useTestApi, type Reply, type TestUser } from "../harness";
import { failed, par } from "./moneyChecks";

// Refresh sessions (gaps row 249). Since gaps row 255 every sign-in and sign-up starts one, and
// a 7-day token from before is refused, so the 2.9.1 app signs in again.

const api = useTestApi();
const call = (method: string, p: string, body?: unknown, token?: string | null): Promise<Reply> => api.send(method, p, body, { token: token ?? null });
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const claims = (token: string) => jwt.decode(token) as { userId: string; name: string; email: string; loginTime: string; sid?: string; iat: number; exp: number };
const SESSION_ENDED = "Your session has ended. Please sign in again";

type Pair = { accessToken: string; refreshToken: string; expiresIn: number };
const signIn = async (u: TestUser): Promise<Pair> => {
    const r = await call("POST", "/auth/login", { email: u.email, password: u.password, session: true });
    assert.equal(r.status, 200, r.text);
    api.resetLimits();
    return r.json.data;
};
const refresh = (refreshToken: string) => call("POST", "/auth/refresh", { refreshToken });
const sessionsOf = (u: TestUser) => api.ro.col("sessions").find<{ _id: ObjectId; tokenHash: string; retiredHashes: string[]; restartedHashes: string[]; createdAt: Date }>({ userId: new ObjectId(u.id) });
/** Moves a session's last rotation back, to stand for a token sent again after the grace window. */
const ageRotation = (sid: string, seconds: number) =>
    api.db().collection("sessions").updateOne({ _id: new ObjectId(sid) }, { $set: { rotatedAt: new Date(Date.now() - seconds * 1000) } });

let u: TestUser;

before(async () => {
    await api.ready();
    u = await api.user("auth");
});

// The bodies the 2.9.1 app (a73b901) sends: app/(auth)/register.tsx, app/(auth)/login.tsx,
// lib/api.ts renew(), lib/profile.ts sign-out.
test("2.9.1's own requests: sign up, sign in with session, read me, refresh, sign out (gaps row 255)", async () => {
    const email = `auth-291-${randomBytes(3).toString("hex")}@example.test`;
    const reg = await call("POST", "/auth/register", { name: "Two Nine One", email, password: PASSWORD, timeZone: "Asia/Kolkata" });
    api.resetLimits();
    assert.equal(reg.status, 201, reg.text);

    const login = await call("POST", "/auth/login", { email, password: PASSWORD, session: true });
    api.resetLimits();
    assert.equal(login.status, 200, login.text);
    const { accessToken, refreshToken } = login.json.data as Pair;
    assert.equal(typeof refreshToken, "string");
    const me = await call("GET", "/auth/me", undefined, accessToken);
    assert.equal(me.status, 200, me.text);
    assert.equal(me.json.data.email, email);

    const renewed = await refresh(refreshToken);
    assert.equal(renewed.status, 200, renewed.text);
    assert.deepEqual(Object.keys(renewed.json.data).sort(), ["accessToken", "expiresIn", "refreshToken"]);
    assert.equal((await call("GET", "/accounts", undefined, renewed.json.data.accessToken)).status, 200);
    assert.equal((await call("POST", "/auth/logout", { refreshToken: renewed.json.data.refreshToken })).status, 200);
    failed(await refresh(renewed.json.data.refreshToken), 401, "unauthenticated");
});

test("sign-in without session and sign-up both start a session; no 7-day token is issued (gaps row 255)", async () => {
    const plain = await call("POST", "/auth/login", { email: u.email, password: PASSWORD });
    api.resetLimits();
    assert.equal(plain.status, 200, plain.text);
    assert.deepEqual(Object.keys(plain.json.data).sort(), ["accessToken", "expiresIn", "refreshToken", "userData"]);
    const c = claims(plain.json.data.accessToken);
    assert.equal(c.exp - c.iat, 3600);
    assert.ok((await sessionsOf(u)).some((s) => String(s._id) === c.sid));

    const email = `auth-reg-${randomBytes(3).toString("hex")}@example.test`;
    const reg = await call("POST", "/auth/register", { name: "Reg Runner", email, password: PASSWORD, timeZone: "Asia/Kolkata" });
    api.resetLimits();
    assert.equal(reg.status, 201, reg.text);
    assert.equal(reg.json.data.email, email);
    const r = claims(reg.json.data.accessToken);
    assert.equal(r.exp - r.iat, 3600);
    assert.equal(typeof r.sid, "string");
    assert.equal((await refresh(reg.json.data.refreshToken)).status, 200);
});

test("a 7-day token from before gaps row 255 is a 401 everywhere, so the app signs in again; POST /auth/session is gone", async () => {
    const payload = { userId: u.id, name: "Test Runner", email: u.email, loginTime: new Date().toISOString() };
    const old = jwt.sign(payload, process.env.JWT_SECRET!, { expiresIn: 60 * 60 * 24 * 7 });
    // lib/api.ts at a73b901: a 401 with no refresh token signs out on every route outside
    // /auth/, and the boot read of /auth/me signs out on a 401 too (app/_layout.tsx).
    for (const p of ["/auth/me", "/accounts", "/dashboard/summary"]) {
        failed(await call("GET", p, undefined, old), 401, "unauthenticated", { message: SESSION_ENDED });
    }
    failed(await call("POST", "/auth/session", {}, old), 404, "route_not_found");
});

test("sign-up: if its session can't be started, no account is left behind and a retry signs up (gaps row 311)", async (t) => {
    const email = `auth-311-${randomBytes(3).toString("hex")}@example.test`;
    const body = { name: "Retry Runner", email, password: PASSWORD, timeZone: "Asia/Kolkata" };
    const create = Session.create.bind(Session) as (...a: unknown[]) => unknown;
    let fail = true;
    t.mock.method(Session, "create", (...a: unknown[]) => {
        if (fail) { fail = false; return Promise.reject(new Error("session store unavailable")); }
        return create(...a);
    });

    const first = await call("POST", "/auth/register", body);
    api.resetLimits();
    assert.equal(first.status, 500, first.text);
    assert.equal(await api.ro.col("users").count({ email }), 0, "the failed sign-up left no account");

    const again = await call("POST", "/auth/register", body);
    api.resetLimits();
    assert.equal(again.status, 201, again.text);
    assert.equal((await sessionsOf({ id: again.json.data._id } as TestUser)).length, 1);
    assert.equal((await call("GET", "/auth/me", undefined, again.json.data.accessToken)).status, 200);
});

test("sign-up with a time zone the server doesn't know falls back to the default zone (gaps row 224)", async () => {
    const zoneOf = async (email: string) => (await api.ro.col("users").find<{ prefs: { timeZone: string } }>({ email }))[0].prefs.timeZone;
    const email = `auth-zone-${randomBytes(3).toString("hex")}@example.test`;
    const r = await call("POST", "/auth/register", { name: "Zone Runner", email, password: PASSWORD, timeZone: "Mars/Olympus_Mons" });
    api.resetLimits();
    assert.equal(r.status, 201, r.text);
    assert.equal(await zoneOf(email), "Asia/Kolkata");
    const known = `auth-zone-${randomBytes(3).toString("hex")}@example.test`;
    assert.equal((await call("POST", "/auth/register", { name: "Zone Runner", email: known, password: PASSWORD, timeZone: "Europe/London" })).status, 201);
    api.resetLimits();
    assert.equal(await zoneOf(known), "Europe/London");
    failed(await call("POST", "/auth/register", { name: "Zone Runner", email: `x${known}`, password: PASSWORD, timeZone: 5 }), 400, "invalid_input", { path: "timeZone" });
    api.resetLimits();
});

test("sign-in with session: both tokens, a 1-hour access token naming its session, the refresh token stored only as a hash", async () => {
    const pair = await signIn(u);
    const r = await call("POST", "/auth/login", { email: u.email, password: PASSWORD, session: true });
    api.resetLimits();
    assert.deepEqual(Object.keys(r.json.data).sort(), ["accessToken", "expiresIn", "refreshToken", "userData"]);
    assert.equal(pair.expiresIn, 3600);
    const c = claims(pair.accessToken);
    assert.equal(c.exp - c.iat, 3600);
    assert.equal(c.userId, u.id, "the offline cache is keyed by userId");
    assert.match(pair.refreshToken, /^[A-Za-z0-9_-]{43}$/);
    const rows = await sessionsOf(u);
    const mine = rows.find((s) => String(s._id) === c.sid);
    assert.ok(mine);
    assert.equal(mine.tokenHash, sha256(pair.refreshToken));
    const stored = JSON.stringify(await api.ro.col("sessions").find({}));
    assert.ok(!stored.includes(pair.refreshToken), "the refresh token itself is stored");
    assert.equal((await call("GET", "/accounts", undefined, pair.accessToken)).status, 200);
    failed(await call("POST", "/auth/login", { email: u.email, password: PASSWORD, session: false }), 400, "invalid_input");
    api.resetLimits();
});

test("refresh: rotates the refresh token and renews an access token that has run out", async () => {
    const pair = await signIn(u);
    const { sid, userId, name, email } = claims(pair.accessToken);
    const lapsed = jwt.sign({ userId, name, email, loginTime: new Date().toISOString(), sid }, process.env.JWT_SECRET!, { expiresIn: -10 });
    failed(await call("GET", "/accounts", undefined, lapsed), 401, "unauthenticated", { message: SESSION_ENDED });

    const r = await refresh(pair.refreshToken);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(Object.keys(r.json.data).sort(), ["accessToken", "expiresIn", "refreshToken"]);
    assert.notEqual(r.json.data.refreshToken, pair.refreshToken);
    assert.equal(claims(r.json.data.accessToken).sid, sid, "the same session");
    assert.equal((await call("GET", "/accounts", undefined, r.json.data.accessToken)).status, 200);
    const row = (await sessionsOf(u)).find((s) => String(s._id) === sid)!;
    assert.equal(row.tokenHash, sha256(r.json.data.refreshToken));
    assert.ok(row.retiredHashes.includes(sha256(pair.refreshToken)));

    // And again from the new one.
    const again = await refresh(r.json.data.refreshToken);
    assert.equal(again.status, 200);
});

test("refresh: a token sent again within the grace window gets a pair (the phone never got the reply)", async () => {
    const pair = await signIn(u);
    const first = await refresh(pair.refreshToken);
    assert.equal(first.status, 200);
    const retry = await refresh(pair.refreshToken);
    assert.equal(retry.status, 200, retry.text);
    assert.equal((await call("GET", "/accounts", undefined, retry.json.data.accessToken)).status, 200);
    // The pair the phone never got is spent; the retry's is the session's now.
    const sid = claims(pair.accessToken).sid!;
    assert.equal((await sessionsOf(u)).find((s) => String(s._id) === sid)!.tokenHash, sha256(retry.json.data.refreshToken));
});

test("refresh: the grace is one use; the same token a second time, still within the window, is a replay", async () => {
    const pair = await signIn(u);
    const sid = claims(pair.accessToken).sid!;
    assert.equal((await refresh(pair.refreshToken)).status, 200);
    const retry = await refresh(pair.refreshToken);
    assert.equal(retry.status, 200, retry.text);

    failed(await refresh(pair.refreshToken), 401, "unauthenticated", { message: SESSION_ENDED });
    assert.ok(!(await sessionsOf(u)).some((s) => String(s._id) === sid), "a second grace use left the session");
    failed(await refresh(retry.json.data.refreshToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, retry.json.data.accessToken), 401, "unauthenticated");
});

test("refresh: parallel grace uses of one token: one gets a pair, the other is a replay", async () => {
    const pair = await signIn(u);
    const sid = claims(pair.accessToken).sid!;
    assert.equal((await refresh(pair.refreshToken)).status, 200);
    const replies = await par(2, () => refresh(pair.refreshToken));
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 401], replies.map((r) => r.text).join("\n"));
    assert.ok(!(await sessionsOf(u)).some((s) => String(s._id) === sid));
});

test("refresh: a replayed token after the grace window ends that session and every access token so far, not the other sessions", async () => {
    const other = await signIn(u);
    const pair = await signIn(u);
    const sid = claims(pair.accessToken).sid!;
    const next = (await refresh(pair.refreshToken)).json.data as Pair;
    await ageRotation(sid, 10 * 60);

    failed(await refresh(pair.refreshToken), 401, "unauthenticated", { message: SESSION_ENDED });
    assert.ok(!(await sessionsOf(u)).some((s) => String(s._id) === sid), "the session survived a replay");
    failed(await refresh(next.refreshToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, next.accessToken), 401, "unauthenticated", { message: SESSION_ENDED });
    failed(await call("GET", "/accounts", undefined, other.accessToken), 401, "unauthenticated");

    // Another phone's session carries on: its next refresh works and so does its new token.
    const renewed = await refresh(other.refreshToken);
    assert.equal(renewed.status, 200, renewed.text);
    assert.equal((await call("GET", "/accounts", undefined, renewed.json.data.accessToken)).status, 200);
});

test("refresh: unknown, expired and malformed tokens are 401 and end nothing", async () => {
    const pair = await signIn(u);
    failed(await refresh(randomBytes(32).toString("base64url")), 401, "unauthenticated", { message: SESSION_ENDED });
    failed(await call("POST", "/auth/refresh", { refreshToken: "" }), 400, "invalid_input");
    failed(await call("POST", "/auth/refresh", {}), 400, "invalid_input");
    assert.equal((await call("GET", "/accounts", undefined, pair.accessToken)).status, 200);

    const sid = claims(pair.accessToken).sid!;
    await api.db().collection("sessions").updateOne({ _id: new ObjectId(sid) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    failed(await refresh(pair.refreshToken), 401, "unauthenticated");
});

test("refresh: two parallel refreshes with the current token both get a pair; exactly one pair stays current", async () => {
    const pair = await signIn(u);
    const sid = claims(pair.accessToken).sid!;
    const replies = await par(2, () => refresh(pair.refreshToken));
    for (const r of replies) assert.equal(r.status, 200, r.text);
    for (const r of replies) assert.equal((await call("GET", "/accounts", undefined, r.json.data.accessToken)).status, 200);
    const current = (await sessionsOf(u)).find((s) => String(s._id) === sid)!.tokenHash;
    const isCurrent = (r: Reply) => sha256(r.json.data.refreshToken) === current;
    assert.equal(replies.filter(isCurrent).length, 1);
    const spent = replies.find((r) => !isCurrent(r))!;
    // The other pair's refresh token is spent: using it is a replay.
    failed(await refresh(spent.json.data.refreshToken), 401, "unauthenticated");
    assert.ok(!(await sessionsOf(u)).some((s) => String(s._id) === sid));
});

test("refresh: a closed account can't refresh, and its sessions go", async () => {
    const v = await api.user("auth-closed");
    const pair = await signIn(v);
    // Closed behind the API's back, to reach rotateSession's own check (DELETE /users/me also wipes).
    await api.db().collection("users").updateOne({ _id: new ObjectId(v.id) }, { $set: { deactivatedAt: new Date() } });
    failed(await refresh(pair.refreshToken), 401, "unauthenticated");
    assert.equal((await sessionsOf(v)).length, 0);
});

test("logout ends the session; an unknown token is fine too", async () => {
    const pair = await signIn(u);
    const r = await call("POST", "/auth/logout", { refreshToken: pair.refreshToken });
    assert.equal(r.status, 200, r.text);
    failed(await refresh(pair.refreshToken), 401, "unauthenticated");
    assert.equal((await call("POST", "/auth/logout", { refreshToken: "never-issued" })).status, 200);
});

test("a session that ends takes its access tokens with it at once: sign-out, the 10-session cap (gaps row 310)", async () => {
    const v = await api.user("auth-out");
    const gone = await signIn(v);
    const kept = await signIn(v);
    assert.equal((await call("GET", "/auth/me", undefined, gone.accessToken)).status, 200);
    assert.equal((await call("POST", "/auth/logout", { refreshToken: gone.refreshToken })).status, 200);
    for (const p of ["/auth/me", "/accounts"]) {
        failed(await call("GET", p, undefined, gone.accessToken), 401, "unauthenticated", { message: SESSION_ENDED });
    }
    assert.equal((await call("GET", "/accounts", undefined, kept.accessToken)).status, 200, "the user's other sessions go on");

    for (let i = 0; i < 10; i++) await signIn(v);
    failed(await call("GET", "/accounts", undefined, kept.accessToken), 401, "unauthenticated", { message: SESSION_ENDED });

    // A sid that names no session, or isn't an id at all, is the same 401, never a 500.
    const c = claims(kept.accessToken);
    for (const sid of [new ObjectId().toHexString(), "not-an-id"]) {
        const forged = jwt.sign({ userId: c.userId, name: c.name, email: c.email, loginTime: c.loginTime, sid }, process.env.JWT_SECRET!, { expiresIn: 60 });
        failed(await call("GET", "/accounts", undefined, forged), 401, "unauthenticated", { message: SESSION_ENDED });
    }
});

test("refresh: rotating keeps the session, so the access token from before the refresh still works for its hour", async () => {
    const pair = await signIn(await api.user("auth-rot"));
    const renewed = await refresh(pair.refreshToken);
    assert.equal(renewed.status, 200, renewed.text);
    assert.equal((await call("GET", "/accounts", undefined, pair.accessToken)).status, 200);
    assert.equal((await call("GET", "/accounts", undefined, renewed.json.data.accessToken)).status, 200);
});

test("change password with a session token: this phone keeps its session, every other sign-in ends", async () => {
    const v = await api.user("auth-pw");
    const before = v.token;
    const other = await signIn(v);
    const mine = await signIn(v);
    const r = await call("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "another-pass-1" }, mine.accessToken);
    api.resetLimits();
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(Object.keys(r.json.data).sort(), ["accessToken", "expiresIn"]);
    assert.equal(claims(r.json.data.accessToken).sid, claims(mine.accessToken).sid);
    assert.equal((await call("GET", "/accounts", undefined, r.json.data.accessToken)).status, 200);
    assert.equal((await call("GET", "/accounts", undefined, mine.accessToken)).status, 200, "the token that changed it stays valid");
    assert.equal((await refresh(mine.refreshToken)).status, 200);

    failed(await refresh(other.refreshToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, other.accessToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, before), 401, "unauthenticated");
});

test("deleting the account ends every session; signing in again starts a new one", async () => {
    const v = await api.user("auth-del");
    const pair = await signIn(v);
    assert.equal((await call("DELETE", "/users/me", undefined, pair.accessToken)).status, 200);
    assert.equal((await sessionsOf(v)).length, 0);
    failed(await refresh(pair.refreshToken), 401, "unauthenticated");
    const back = await signIn(v);
    assert.equal((await call("GET", "/accounts", undefined, back.accessToken)).status, 200);
    assert.equal((await refresh(back.refreshToken)).status, 200);
});

test("at most 10 sessions per user: the oldest goes", async () => {
    const v = await api.user("auth-many");
    const first = await signIn(v);
    for (let i = 0; i < 10; i++) await signIn(v);
    assert.equal((await sessionsOf(v)).length, 10);
    failed(await refresh(first.refreshToken), 401, "unauthenticated");
});

test("refresh is rate limited per IP like the other auth routes: 60 per 15 minutes", async () => {
    api.resetLimits();
    for (let i = 0; i < 60; i++) assert.equal((await refresh("not-a-token")).status, 401);
    const r = await refresh("not-a-token");
    failed(r, 429, "rate_limited", { message: MESSAGES.rateLimitedAuth });
    assert.ok(Number(r.headers.get("retry-after")) > 0);
    failed(await call("POST", "/auth/logout", { refreshToken: "x" }), 429, "rate_limited");
    api.resetLimits();
});
