import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
const ObjectId = Types.ObjectId;
import { PASSWORD, client, consentBody, useTestApi } from "../harness";
import { MAX_SESSIONS } from "../../src/constants";
import { hashToken } from "../../src/utils/tokens";

const api = useTestApi();
const secret = () => process.env.SNW_JWT_SECRET!;
const sessions = (userId: string) => api.db().collection("snw_sessions").countDocuments({ userId: new ObjectId(userId) });

describe("sign-up", () => {
    it("creates the account, a session and a 'given' consent row, and the token opens /me", async () => {
        const email = `New-${randomBytes(3).toString("hex")}@Example.test`;
        const r = await api.send("POST", "/auth/register", { email: `  ${email} `, password: PASSWORD, name: "Asha", timeZone: "Asia/Kolkata", consent: consentBody });
        assert.equal(r.status, 201, r.text);
        const { user, accessToken, refreshToken, consentCurrent } = r.json.data;
        assert.equal(user.email, email.toLowerCase());
        assert.deepEqual(Object.keys(user).sort(), ["_id", "consent", "email", "goals", "name", "nutrientTargetKinds", "nutrientTargets", "since", "timeZone", "useModel"]);
        assert.deepEqual(user.goals, { kcalTarget: null, workoutsPerWeek: null, targetWeightG: null, waterGlasses: null });
        assert.deepEqual(user.nutrientTargets, {});
        assert.equal(user.consent.noticeVersion, 1);
        assert.equal(consentCurrent, true);
        assert.ok(accessToken && refreshToken);
        const stored = await api.db().collection("snw_users").findOne({ email: email.toLowerCase() });
        assert.ok(stored && stored.password !== PASSWORD && String(stored.password).startsWith("$2"));
        assert.equal(await api.db().collection("snw_consentlogs").countDocuments({ userId: stored._id, action: "given", noticeVersion: 1 }), 1);
        const s = await api.db().collection("snw_sessions").findOne({ userId: stored._id });
        assert.equal(s?.tokenHash, hashToken(refreshToken));
        assert.equal(JSON.stringify(s).includes(refreshToken), false);
        const me = await client(api.base, () => accessToken)("GET", "/me");
        assert.equal(me.status, 200);
        assert.equal(me.json.data.user._id, user._id);
        api.resetLimits();
    });

    it("refuses without both ticks, with an old notice, a bad zone, a short password or an extra field", async () => {
        const base = { email: `x-${randomBytes(3).toString("hex")}@example.test`, password: PASSWORD, timeZone: "Asia/Kolkata", consent: consentBody };
        const cases: [Record<string, unknown>, string][] = [
            [{ ...base, consent: { ...consentBody, adult: false } }, "Tick that you're 18 or older"],
            [{ ...base, consent: { ...consentBody, agree: false } }, "Tick that you agree to the notice"],
            [{ ...base, consent: { noticeVersion: 0, adult: true, agree: true } }, "The notice has changed. Read it again and agree"],
            [{ ...base, consent: undefined }, "Consent is required"],
            [{ ...base, timeZone: "Mars/Olympus" }, "That time zone isn't recognised"],
            [{ ...base, password: "short" }, "Password needs at least 8 characters"],
            [{ ...base, email: "not-an-email" }, "That email doesn't look right"],
            [{ ...base, isAdmin: true }, "This request had something the server didn't expect. Please update the app"],
        ];
        for (const [body, message] of cases) {
            const r = await api.send("POST", "/auth/register", body);
            assert.deepEqual([r.status, r.json.code, r.json.message], [400, "invalid_input", message], JSON.stringify(body));
            api.resetLimits();
        }
        assert.equal(await api.db().collection("snw_users").countDocuments({ email: base.email }), 0);
    });

    it("says an email is taken whatever its case", async () => {
        const u = await api.user("taken");
        const r = await api.send("POST", "/auth/register", { email: u.email.toUpperCase(), password: PASSWORD, timeZone: "UTC", consent: consentBody });
        assert.deepEqual([r.status, r.json.code], [409, "duplicate"]);
        api.resetLimits();
    });
});

describe("sign-in", () => {
    it("gives a new session per phone, and the same message for a wrong password and an unknown email", async () => {
        const u = await api.user("login");
        const ok = await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD });
        assert.equal(ok.status, 200);
        assert.equal(ok.json.data.consentCurrent, true);
        assert.notEqual(ok.json.data.refreshToken, u.refreshToken);
        assert.equal(await sessions(u.id), 2);
        const wrong = await api.send("POST", "/auth/login", { email: u.email, password: "wrong-pass-123" });
        const unknown = await api.send("POST", "/auth/login", { email: "nobody@example.test", password: PASSWORD });
        assert.deepEqual([wrong.status, wrong.json.code, wrong.json.message], [401, "invalid_credentials", "That email and password don't match"]);
        assert.deepEqual([unknown.status, unknown.json.code, unknown.json.message], [401, "invalid_credentials", wrong.json.message]);
        api.resetLimits();
    });

    it(`keeps at most ${MAX_SESSIONS} sessions, dropping the oldest`, async () => {
        const u = await api.user("many");
        for (let i = 0; i < MAX_SESSIONS; i += 1) { await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD }); api.resetLimits(); }
        assert.equal(await sessions(u.id), MAX_SESSIONS);
        const first = await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken });
        assert.equal(first.status, 401, "the sign-up session was the oldest");
    });

    it("limits sign-in to 10 tries per IP per 15 minutes, with Retry-After", async () => {
        api.resetLimits();
        let last;
        for (let i = 0; i < 11; i += 1) last = await api.send("POST", "/auth/login", { email: "nobody@example.test", password: "whatever-123" });
        assert.deepEqual([last!.status, last!.json.code], [429, "rate_limited"]);
        assert.ok(Number(last!.headers.get("retry-after")) > 0);
        api.resetLimits();
    });
});

describe("refresh rotation", () => {
    it("swaps the refresh token for a new pair; the old access token still works until it expires", async () => {
        const u = await api.user("rotate");
        const r = await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken });
        assert.equal(r.status, 200);
        assert.deepEqual(Object.keys(r.json.data).sort(), ["accessToken", "refreshToken"]);
        assert.notEqual(r.json.data.refreshToken, u.refreshToken);
        assert.equal((await client(api.base, () => r.json.data.accessToken)("GET", "/me")).status, 200);
        assert.equal((await u.send("GET", "/me")).status, 200);
        const again = await api.send("POST", "/auth/refresh", { refreshToken: r.json.data.refreshToken });
        assert.equal(again.status, 200, "the rotated-to token works once");
    });

    it("a reused refresh token ends every session and every access token of that user, and no one else's", async () => {
        const u = await api.user("reuse");
        const other = await api.user("bystander");
        await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD });
        api.resetLimits();
        const rotated = await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken });
        assert.equal(rotated.status, 200);
        const replay = await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken });
        assert.deepEqual([replay.status, replay.json.code, replay.json.message], [401, "unauthenticated", "Your session has ended. Please sign in again"]);
        assert.equal(await sessions(u.id), 0);
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: rotated.json.data.refreshToken })).status, 401);
        assert.equal((await client(api.base, () => rotated.json.data.accessToken)("GET", "/me")).status, 401);
        assert.equal((await u.send("GET", "/me")).status, 401);
        assert.equal(await sessions(other.id), 1);
        assert.equal((await other.send("GET", "/me")).status, 200);
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: other.refreshToken })).status, 200);
    });

    it("refuses an expired, unknown or empty refresh token", async () => {
        const u = await api.user("expired");
        await api.db().collection("snw_sessions").updateOne({ userId: new ObjectId(u.id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken })).status, 401);
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: randomBytes(32).toString("base64url") })).status, 401);
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: "" })).status, 400);
    });

    it("sign-out ends only that phone's session; an unknown token is fine", async () => {
        const u = await api.user("logout");
        const second = await api.send("POST", "/auth/login", { email: u.email, password: PASSWORD });
        api.resetLimits();
        const out = await api.send("POST", "/auth/logout", { refreshToken: u.refreshToken });
        assert.equal(out.status, 204);
        assert.equal(out.text, "");
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken })).status, 401);
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: second.json.data.refreshToken })).status, 200);
        assert.equal((await api.send("POST", "/auth/logout", { refreshToken: "never-issued" })).status, 204);
    });
});

describe("token separation", () => {
    it("refuses anything but a Snack n Sweat access token", async () => {
        const u = await api.user("tokens");
        const otherSecret = `save-n-spend-${randomBytes(24).toString("hex")}`;
        const loginTime = new Date().toISOString();
        const tokens: Record<string, string> = {
            // Save n Spend's shape: its own secret, `userId` claim, no audience, 7 days.
            saveNSpend: jwt.sign({ userId: u.id, name: "Test Runner", email: u.email, loginTime }, otherSecret, { expiresIn: "7d" }),
            saveNSpendShapeOurSecret: jwt.sign({ userId: u.id, name: "Test Runner", email: u.email, loginTime }, secret(), { expiresIn: "7d" }),
            noAudience: jwt.sign({ loginTime }, secret(), { subject: u.id, expiresIn: 3600 }),
            wrongAudience: jwt.sign({ loginTime }, secret(), { subject: u.id, audience: "save-n-spend", expiresIn: 3600 }),
            rightAudienceWrongSecret: jwt.sign({ loginTime }, otherSecret, { subject: u.id, audience: "snack-n-sweat", expiresIn: 3600 }),
            otherAlgorithm: jwt.sign({ loginTime }, secret(), { subject: u.id, audience: "snack-n-sweat", algorithm: "HS512", expiresIn: 3600 }),
            unsigned: jwt.sign({ loginTime, aud: "snack-n-sweat", sub: u.id }, "", { algorithm: "none" } as jwt.SignOptions),
            expired: jwt.sign({ loginTime, exp: Math.floor(Date.now() / 1000) - 10 }, secret(), { subject: u.id, audience: "snack-n-sweat" }),
            noLoginTime: jwt.sign({}, secret(), { subject: u.id, audience: "snack-n-sweat", expiresIn: 3600 }),
            otherUser: jwt.sign({ loginTime }, secret(), { subject: new ObjectId().toHexString(), audience: "snack-n-sweat", expiresIn: 3600 }),
            notAnId: jwt.sign({ loginTime }, secret(), { subject: "admin", audience: "snack-n-sweat", expiresIn: 3600 }),
            refreshAsAccess: u.refreshToken,
            garbage: "abc.def.ghi",
        };
        for (const [name, token] of Object.entries(tokens)) {
            const r = await client(api.base, () => token)("GET", "/me");
            assert.deepEqual([r.status, r.json.code], [401, "unauthenticated"], name);
            assert.match(r.headers.get("www-authenticate") ?? "", /snack-n-sweat/, name);
        }
        const none = await api.send("GET", "/me");
        assert.deepEqual([none.status, none.json.message], [401, "Please sign in again"]);
        assert.equal((await u.send("GET", "/me")).status, 200);
    });

    it("signs access tokens for one hour with the Snack n Sweat audience and HS256", async () => {
        const u = await api.user("claims");
        const decoded = jwt.decode(u.accessToken, { complete: true }) as jwt.Jwt & { payload: jwt.JwtPayload };
        assert.equal(decoded.header.alg, "HS256");
        assert.equal(decoded.payload.aud, "snack-n-sweat");
        assert.equal(decoded.payload.sub, u.id);
        assert.equal(decoded.payload.exp! - decoded.payload.iat!, 3600);
        assert.equal("userId" in decoded.payload, false, "no Save n Spend claim");
        assert.equal("email" in decoded.payload, false, "no email in the token");
    });

    it("refuses the token of a user who is gone", async () => {
        const u = await api.user("gone");
        await api.db().collection("snw_users").deleteOne({ _id: new ObjectId(u.id) });
        assert.equal((await u.send("GET", "/me")).status, 401);
        assert.equal((await api.send("POST", "/auth/refresh", { refreshToken: u.refreshToken })).status, 401);
        assert.equal(await sessions(u.id), 0);
    });
});
