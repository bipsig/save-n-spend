import test, { before } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import { MESSAGES } from "../../src/utils/messages";
import { PASSWORD, useTestApi, type Reply, type TestUser } from "../harness";
import { failed, par } from "./moneyChecks";

// Refresh sessions (gaps row 249) and what the 2.9.0 app still relies on: sign-in without
// `session` answers today's fields with a 7-day token, and such tokens work everywhere (the
// route matrix runs on them too, since the harness signs in that way).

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
const cutoffOf = async (u: TestUser) => (await api.ro.col("users").find<{ tokensValidAfter?: Date | null }>({ _id: new ObjectId(u.id) }))[0].tokensValidAfter ?? null;
/** Moves a session's last rotation back, to stand for a token sent again after the grace window. */
const ageRotation = (sid: string, seconds: number) =>
    api.db().collection("sessions").updateOne({ _id: new ObjectId(sid) }, { $set: { rotatedAt: new Date(Date.now() - seconds * 1000) } });

let u: TestUser;

before(async () => {
    await api.ready();
    u = await api.user("auth");
});

test("compat: sign-in without session answers exactly today's fields and a 7-day token", async () => {
    const r = await call("POST", "/auth/login", { email: u.email, password: PASSWORD });
    api.resetLimits();
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.json.data).sort(), ["accessToken", "userData"]);
    assert.deepEqual(Object.keys(r.json.data.userData).sort(), ["email", "name"]);
    const c = claims(r.json.data.accessToken);
    assert.equal(c.exp - c.iat, 7 * 24 * 60 * 60);
    assert.equal(c.sid, undefined);
    assert.equal(c.userId, u.id);
    assert.equal((await call("GET", "/accounts", undefined, r.json.data.accessToken)).status, 200);
    assert.equal((await sessionsOf(u)).length, 0, "a 7-day sign-in starts no session");
});

test("compat: a 7-day token signed the way 2.9.0's server did works on every kind of route until it expires", async () => {
    const payload = { userId: u.id, name: "Test Runner", email: u.email, loginTime: new Date().toISOString() };
    const old = jwt.sign(payload, process.env.JWT_SECRET!, { expiresIn: 60 * 60 * 24 * 7 });
    for (const [method, p, body] of [
        ["GET", "/auth/me"], ["GET", "/accounts"], ["GET", "/dashboard/summary"], ["GET", "/transactions"], ["GET", "/users/me"],
        ["PATCH", "/users/me", { name: "Test Runner" }],
    ] as const) {
        const r = await call(method, p, body, old);
        assert.equal(r.status, 200, `${method} ${p}: ${r.text.slice(0, 200)}`);
    }
    const expired = jwt.sign({ ...payload, iat: Math.floor(Date.now() / 1000) - 8 * 86_400 }, process.env.JWT_SECRET!, { expiresIn: 60 * 60 * 24 * 7 });
    failed(await call("GET", "/accounts", undefined, expired), 401, "unauthenticated", { message: SESSION_ENDED });
});

test("compat: sign-up answers the user and a 7-day token, as before", async () => {
    const email = `auth-reg-${randomBytes(3).toString("hex")}@example.test`;
    const r = await call("POST", "/auth/register", { name: "Reg Runner", email, password: PASSWORD, timeZone: "Asia/Kolkata" });
    api.resetLimits();
    assert.equal(r.status, 201, r.text);
    assert.ok(!("refreshToken" in r.json.data));
    const c = claims(r.json.data.accessToken);
    assert.equal(c.exp - c.iat, 7 * 24 * 60 * 60);
    assert.equal(c.sid, undefined);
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

test("change password with a session token: this phone keeps its session, every other sign-in ends", async () => {
    const v = await api.user("auth-pw");
    const legacy = v.token;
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
    failed(await call("GET", "/accounts", undefined, legacy), 401, "unauthenticated");
});

test("compat: change password with a 7-day token answers only a 7-day token and ends every session", async () => {
    const v = await api.user("auth-pw-old");
    const session = await signIn(v);
    const r = await call("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "another-pass-1" }, v.token);
    api.resetLimits();
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(Object.keys(r.json.data), ["accessToken"]);
    const c = claims(r.json.data.accessToken);
    assert.equal(c.exp - c.iat, 7 * 24 * 60 * 60);
    assert.equal((await call("GET", "/accounts", undefined, r.json.data.accessToken)).status, 200);
    assert.equal((await call("GET", "/accounts", undefined, v.token)).status, 200, "2.8.5 ignores the reply and keeps its token");
    failed(await refresh(session.refreshToken), 401, "unauthenticated");
    assert.equal((await sessionsOf(v)).length, 0);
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

test("POST /auth/session: a 7-day token gets a session; a session token is 409; no token is 401", async () => {
    const v = await api.user("auth-upgrade");
    const r = await call("POST", "/auth/session", {}, v.token);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(Object.keys(r.json.data).sort(), ["accessToken", "expiresIn", "refreshToken"]);
    assert.ok(claims(r.json.data.accessToken).sid);
    assert.equal((await refresh(r.json.data.refreshToken)).status, 200);
    assert.equal((await call("GET", "/accounts", undefined, v.token)).status, 200, "the 7-day token still works");
    failed(await call("POST", "/auth/session", {}, r.json.data.accessToken), 409, "conflict", { message: MESSAGES.alreadyRenews });
    failed(await call("POST", "/auth/session", {}), 401, "unauthenticated");
});

const move = (token: string) => call("POST", "/auth/session", {}, token);

test("POST /auth/session repeated before the first refresh gets the same session with new tokens; it evicts no phone", async () => {
    const v = await api.user("auth-move-once");
    const phone = await signIn(v);
    const first = await move(v.token);
    assert.equal(first.status, 200, first.text);
    const sid = claims(first.json.data.accessToken).sid;
    let last = first;
    for (let i = 0; i < 10; i++) {
        const again = await move(v.token);
        assert.equal(again.status, 200, again.text);
        assert.equal(claims(again.json.data.accessToken).sid, sid, "a repeat made a second session");
        assert.notEqual(again.json.data.refreshToken, last.json.data.refreshToken);
        last = again;
    }
    api.resetLimits();
    assert.equal((await sessionsOf(v)).length, 2);
    assert.equal((await refresh(phone.refreshToken)).status, 200, "a repeated move evicted a phone");
    assert.equal((await sessionsOf(v)).find((s) => String(s._id) === sid)!.restartedHashes.length, 10);
    assert.equal((await refresh(last.json.data.refreshToken)).status, 200);
    assert.equal((await call("GET", "/accounts", undefined, v.token)).status, 200, "a move ends the 7-day token");

    const legacy = await call("POST", "/auth/login", { email: v.email, password: v.password });
    api.resetLimits();
    const other = await move(legacy.json.data.accessToken);
    assert.equal(other.status, 200, other.text);
    assert.equal((await sessionsOf(v)).length, 3);
});

test("POST /auth/session: lost reply end to end; the next launch moves again, the unreceived pair is dead, the session lives", async () => {
    const v = await api.user("auth-move-lost");
    const lost = await move(v.token);
    assert.equal(lost.status, 200, lost.text);
    const [made] = await sessionsOf(v);
    const launch = await move(v.token);
    assert.equal(launch.status, 200, launch.text);
    const [session] = await sessionsOf(v);
    assert.equal((await sessionsOf(v)).length, 1);
    assert.equal(session.tokenHash, sha256(launch.json.data.refreshToken));
    assert.deepEqual(session.retiredHashes, []);
    assert.deepEqual(session.restartedHashes, [sha256(lost.json.data.refreshToken)], "the replaced token is kept as dead");
    assert.deepEqual(session.createdAt, made.createdAt, "a restart keeps the sign-in time");

    // The phone never got the lost reply, so it never sends that refresh token: its pair carries on.
    assert.equal((await call("GET", "/accounts", undefined, launch.json.data.accessToken)).status, 200);
    const renewed = await refresh(launch.json.data.refreshToken);
    assert.equal(renewed.status, 200, renewed.text);
    assert.equal((await call("GET", "/accounts", undefined, renewed.json.data.accessToken)).status, 200);
    assert.equal((await refresh(renewed.json.data.refreshToken)).status, 200);
    assert.equal((await call("GET", "/accounts", undefined, v.token)).status, 200);
    assert.equal(await cutoffOf(v), null);
    assert.equal((await sessionsOf(v)).length, 1);
});

test("POST /auth/session: a copy that restarts the owner's unrefreshed session days later is a replay once the owner refreshes", async () => {
    const v = await api.user("auth-move-copy");
    const phone = await signIn(v);
    const owner = await move(v.token);
    assert.equal(owner.status, 200, owner.text);
    const sid = claims(owner.json.data.accessToken).sid;
    // The owner hasn't opened the app since the move: no refresh for 3 days.
    const old = new Date(Date.now() - 3 * 86_400_000);
    await api.db().collection("sessions").updateOne({ _id: new ObjectId(sid) }, { $set: { createdAt: old, lastUsedAt: old } });

    const copy = await move(v.token);
    assert.equal(copy.status, 200, copy.text);
    assert.equal(claims(copy.json.data.accessToken).sid, sid);

    failed(await refresh(owner.json.data.refreshToken), 401, "unauthenticated", { message: SESSION_ENDED });
    assert.ok(!(await sessionsOf(v)).some((s) => String(s._id) === sid), "the copy's session survived the owner's refresh");
    assert.ok(await cutoffOf(v), "tokensValidAfter was not stamped");
    failed(await refresh(copy.json.data.refreshToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, copy.json.data.accessToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, v.token), 401, "unauthenticated", { message: SESSION_ENDED });
    failed(await move(v.token), 401, "unauthenticated");
    api.resetLimits();
    assert.equal((await sessionsOf(v)).length, 1, "the 7-day token made a session after the replay");

    // The owner's other phone carries on.
    const renewed = await refresh(phone.refreshToken);
    assert.equal(renewed.status, 200, renewed.text);
    assert.equal((await call("GET", "/accounts", undefined, renewed.json.data.accessToken)).status, 200);
});

test("POST /auth/session: a copy that restarted the owner's move and signs that session out ends every token, so the evidence isn't lost", async () => {
    const v = await api.user("auth-move-copy-logout");
    const phone = await signIn(v);
    const owner = await move(v.token);
    assert.equal(owner.status, 200, owner.text);
    const copy = await move(v.token);
    assert.equal(copy.status, 200, copy.text);

    assert.equal((await call("POST", "/auth/logout", { refreshToken: copy.json.data.refreshToken })).status, 200);
    assert.ok(await cutoffOf(v), "tokensValidAfter was not stamped");
    failed(await call("GET", "/accounts", undefined, v.token), 401, "unauthenticated", { message: SESSION_ENDED });
    failed(await move(v.token), 401, "unauthenticated");
    failed(await refresh(owner.json.data.refreshToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, phone.accessToken), 401, "unauthenticated");
    api.resetLimits();
    assert.equal((await sessionsOf(v)).length, 1, "only the other phone's session is left");

    // A session no move restarted signs out alone.
    const w = await api.user("auth-move-logout-plain");
    const plain = await move(w.token);
    assert.equal((await call("POST", "/auth/logout", { refreshToken: plain.json.data.refreshToken })).status, 200);
    assert.equal(await cutoffOf(w), null);
    assert.equal((await call("GET", "/accounts", undefined, w.token)).status, 200);
    api.resetLimits();
});

test("POST /auth/session: a copy restarting 21 times can't push the owner's token out; the owner's refresh is still a replay", async () => {
    const v = await api.user("auth-move-copy-flood");
    const owner = await move(v.token);
    assert.equal(owner.status, 200, owner.text);
    const sid = claims(owner.json.data.accessToken).sid;
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await move(v.token)).status);
    api.resetLimits();
    const [held] = await sessionsOf(v);

    failed(await refresh(owner.json.data.refreshToken), 401, "unauthenticated", { message: SESSION_ENDED });
    assert.ok(!(await sessionsOf(v)).some((s) => String(s._id) === sid), "the copy's session survived the owner's refresh");
    assert.ok(await cutoffOf(v), "tokensValidAfter was not stamped");
    failed(await call("GET", "/accounts", undefined, v.token), 401, "unauthenticated", { message: SESSION_ENDED });

    assert.deepEqual(statuses, [...Array(20).fill(200), 409], "the 21st restart is refused");
    assert.equal(held.restartedHashes.length, 20);
    assert.equal(held.restartedHashes[0], sha256(owner.json.data.refreshToken));
});

test("POST /auth/session: the owner restarting after a copy moved first makes the copy's refresh a replay", async () => {
    const v = await api.user("auth-move-copy-first");
    const copy = await move(v.token);
    const owner = await move(v.token);
    assert.equal(owner.status, 200, owner.text);
    failed(await refresh(copy.json.data.refreshToken), 401, "unauthenticated", { message: SESSION_ENDED });
    assert.equal((await sessionsOf(v)).length, 0);
    assert.ok(await cutoffOf(v));
    failed(await refresh(owner.json.data.refreshToken), 401, "unauthenticated");
    failed(await call("GET", "/accounts", undefined, v.token), 401, "unauthenticated");
});

test("POST /auth/session racing the session's first refresh: refresh first is a 409, restart first makes that refresh a replay", async () => {
    const outcome = async (v: TestUser, m: Reply, r: Reply) => {
        const sessions = await sessionsOf(v);
        const cut = await cutoffOf(v);
        if (m.status === 409) {
            failed(m, 409, "conflict", { message: MESSAGES.alreadyRenews });
            assert.equal(r.status, 200, r.text);
            assert.equal(sessions.length, 1);
            assert.equal(sessions[0].tokenHash, sha256(r.json.data.refreshToken));
            assert.equal(cut, null);
            assert.equal((await refresh(r.json.data.refreshToken)).status, 200);
            return "refresh first";
        }
        assert.equal(m.status, 200, m.text);
        failed(r, 401, "unauthenticated", { message: SESSION_ENDED });
        assert.equal(sessions.length, 0);
        assert.ok(cut);
        failed(await refresh(m.json.data.refreshToken), 401, "unauthenticated");
        failed(await call("GET", "/accounts", undefined, v.token), 401, "unauthenticated");
        return "restart first";
    };

    const a = await api.user("auth-move-race-refresh-first");
    const aPair = (await move(a.token)).json.data as Pair;
    const aRefresh = await refresh(aPair.refreshToken);
    assert.equal(await outcome(a, await move(a.token), aRefresh), "refresh first");

    const b = await api.user("auth-move-race-restart-first");
    const bPair = (await move(b.token)).json.data as Pair;
    const bMove = await move(b.token);
    assert.equal(await outcome(b, bMove, await refresh(bPair.refreshToken)), "restart first");

    for (let trial = 0; trial < 10; trial++) {
        const v = await api.user(`auth-move-race-refresh-${trial}`);
        const pair = (await move(v.token)).json.data as Pair;
        const [m, r] = await Promise.all([move(v.token), refresh(pair.refreshToken)]);
        await outcome(v, m, r);
        api.resetLimits();
    }
});

test("POST /auth/session after the moved session's first refresh is 409 and changes nothing", async () => {
    const v = await api.user("auth-move-used");
    const first = await move(v.token);
    const renewed = await refresh(first.json.data.refreshToken);
    assert.equal(renewed.status, 200, renewed.text);
    const before = await sessionsOf(v);
    for (let i = 0; i < 3; i++) failed(await move(v.token), 409, "conflict", { message: MESSAGES.alreadyRenews });
    api.resetLimits();
    assert.deepEqual(await sessionsOf(v), before);
    assert.equal((await refresh(renewed.json.data.refreshToken)).status, 200);
});

test("POST /auth/session: parallel moves of one 7-day token make one session with one live pair", async () => {
    for (let trial = 0; trial < 5; trial++) {
        const v = await api.user(`auth-move-race-${trial}`);
        const replies = await par(4, () => move(v.token));
        api.resetLimits();
        const ok = replies.filter((r) => r.status === 200);
        assert.ok(ok.length >= 1, replies.map((r) => r.text).join("\n"));
        for (const r of replies.filter((x) => x.status !== 200)) failed(r, 409, "conflict", { message: MESSAGES.alreadyRenews });
        const sessions = await sessionsOf(v);
        assert.equal(sessions.length, 1);
        assert.equal(new Set(ok.map((r) => claims(r.json.data.accessToken).sid)).size, 1);
        assert.equal(ok.filter((r) => sha256(r.json.data.refreshToken) === sessions[0].tokenHash).length, 1);
    }
});

test("POST /auth/session nearby inputs: expired 7-day token, one cut by a password change, a moved session signed out", async () => {
    const v = await api.user("auth-move-edges");
    const payload = { userId: v.id, name: "Test Runner", email: v.email, loginTime: new Date(Date.now() - 8 * 86_400_000).toISOString() };
    const expired = jwt.sign({ ...payload, iat: Math.floor(Date.now() / 1000) - 8 * 86_400 }, process.env.JWT_SECRET!, { expiresIn: 60 * 60 * 24 * 7 });
    failed(await move(expired), 401, "unauthenticated", { message: SESSION_ENDED });
    assert.equal((await sessionsOf(v)).length, 0);

    // Signed out: the mark went with the session, so the token moves once more (the shortcut).
    const first = await move(v.token);
    assert.equal((await call("POST", "/auth/logout", { refreshToken: first.json.data.refreshToken })).status, 200);
    const again = await move(v.token);
    assert.equal(again.status, 200, again.text);
    assert.equal((await sessionsOf(v)).length, 1);

    // Another 7-day token of the account, cut by a password change made with v.token.
    const legacy = (await call("POST", "/auth/login", { email: v.email, password: v.password })).json.data.accessToken;
    api.resetLimits();
    const pw = await call("POST", "/auth/change-password", { currentPassword: PASSWORD, newPassword: "another-pass-1" }, v.token);
    api.resetLimits();
    assert.equal(pw.status, 200, pw.text);
    failed(await move(legacy), 401, "unauthenticated");
    assert.equal((await sessionsOf(v)).length, 0);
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
