import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fake, relaunch } from "../test/node";

const keychain = new Map<string, string>();
const files = new Map<string, string>();
/** What the keychain does: answer, refuse reads (a locked or broken keychain), or refuse everything. */
let keychainMode: "ok" | "unreadable" | "broken" = "ok";
const refuse = (writes: boolean) => {
  if (keychainMode === "broken" || (keychainMode === "unreadable" && !writes)) throw new Error("User interaction is not allowed.");
};
fake("expo-secure-store", {
  getItemAsync: async (k: string) => (refuse(false), keychain.get(k) ?? null),
  setItemAsync: async (k: string, v: string) => (refuse(true), void keychain.set(k, v)),
  deleteItemAsync: async (k: string) => (refuse(true), void keychain.delete(k)),
});
fake("expo-file-system/legacy", {
  documentDirectory: "/docs/",
  getInfoAsync: async (p: string) => ({ exists: files.has(p) || [...files.keys()].some((k) => k.startsWith(p)) }),
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async (p: string) => files.get(p) ?? "",
  writeAsStringAsync: async (p: string, v: string) => void files.set(p, v),
  deleteAsync: async (p: string) => {
    for (const k of [...files.keys()]) if (k.startsWith(p)) files.delete(k);
  },
});
fake("expo-constants", { default: { expoConfig: {} } });
// lib/account reaches the toast store (pending deletes flush on sign-out), which needs these two.
fake("react-native", { AccessibilityInfo: { announceForAccessibility: () => {} } });
fake("expo-haptics", { impactAsync: async () => {}, selectionAsync: async () => {}, notificationAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} });

const jwt = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.s`;
const user = { _id: "u1", email: "asha@example.com", name: null, timeZone: "Asia/Kolkata", since: "2026-12-28T00:00:00Z", consent: { givenAt: "2026-12-28T00:00:00Z", noticeVersion: 1, adult: true }, goals: {}, useModel: false };
const PAUSED = JSON.stringify({ success: false, statusCode: 503, code: "paused", message: "Snack n Sweat is paused.", data: null, requestId: "R1" });

// The server with its database away: health says up (db connecting), every data route says paused.
const dbAway = (async (url: string) =>
  String(url).endsWith("/snw/health")
    ? new Response(JSON.stringify({ ok: true, db: "connecting" }), { status: 200 })
    : new Response(PAUSED, { status: 503 })) as typeof fetch;

const load = () => {
  relaunch();
  return {
    boot: (require("@/lib/boot") as typeof import("@/lib/boot")).boot,
    session: (require("@/store/session") as typeof import("@/store/session")).useSession,
    wake: (require("@/store/wake") as typeof import("@/store/wake")).useWake,
    connectivity: (require("@/store/connectivity") as typeof import("@/store/connectivity")).useConnectivity,
  };
};

beforeEach(() => {
  keychainMode = "ok";
  keychain.clear();
  files.clear();
});

test("signed in, then relaunched while the database is away: the saved copy opens with the paused flag", async () => {
  // First run: sign in, which saves the /me copy.
  const first = load();
  await first.session.getState().signIn({ accessToken: jwt("u1"), refreshToken: "r1", user: user as never, consentCurrent: true });

  // Relaunch: fresh modules, the same keychain and files.
  const app = load();
  globalThis.fetch = dbAway;
  await app.boot();
  assert.equal(app.session.getState().status, "authed");
  assert.equal(app.session.getState().user?._id, "u1");
  assert.equal(app.connectivity.getState().paused, true);
  assert.notEqual(app.wake.getState().phase, "unreachable");
  app.connectivity.getState().reportPaused(false);
});

test("health 200 and /me 503 paused with nothing saved: the gate says paused, not unreachable", async () => {
  keychain.set("snw.accessToken", jwt("u1"));
  keychain.set("snw.refreshToken", "r1");
  const app = load();
  globalThis.fetch = dbAway;
  await app.boot();
  assert.equal(app.wake.getState().phase, "paused");
  assert.equal(app.session.getState().status, "loading");
  assert.ok(keychain.has("snw.accessToken"), "a paused server never signs anyone out");
  app.connectivity.getState().reportPaused(false);
});

test("no answer at all with nothing saved is still unreachable", async () => {
  keychain.set("snw.accessToken", jwt("u1"));
  keychain.set("snw.refreshToken", "r1");
  const app = load();
  let calls = 0;
  globalThis.fetch = (async (url: string) => {
    calls++;
    if (String(url).endsWith("/snw/health")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
    throw new TypeError("Network request failed");
  }) as typeof fetch;
  await app.boot();
  assert.equal(app.wake.getState().phase, "unreachable");
  assert.ok(calls >= 2);
  app.connectivity.getState().reportOnline();
});

test("Delete account closes it: DELETE /me with the password, signed out here, and Welcome says how to reopen", async () => {
  const app = load();
  const { deleteAccount, useFarewell } = require("@/lib/account") as typeof import("@/lib/account");
  await app.session.getState().signIn({ accessToken: jwt("u1"), refreshToken: "r1", user: user as never, consentCurrent: true });
  const calls: { url: string; method?: string; body?: string }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), method: init.method, body: init.body as string });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  await deleteAccount("my-pass-1");
  const del = calls.filter((c) => c.method === "DELETE");
  assert.equal(del.length, 1);
  assert.match(del[0].url, /\/snw\/api\/v1\/me$/);
  assert.deepEqual(JSON.parse(del[0].body ?? "{}"), { password: "my-pass-1" });
  assert.equal(app.session.getState().status, "guest");
  assert.equal(keychain.has("snw.refreshToken"), false);
  assert.equal(useFarewell.getState().message, "Account deleted. Sign in again to reopen it.");
});

const healthy = (async (url: string) =>
  String(url).endsWith("/snw/health")
    ? new Response(JSON.stringify({ ok: true }), { status: 200 })
    : new Response(JSON.stringify({ success: true, statusCode: 200, message: "ok", data: { user } }), { status: 200 })) as typeof fetch;

test("an unreadable keychain at launch clears the session and opens Welcome, not a blank screen", async () => {
  keychain.set("snw.accessToken", jwt("u1"));
  keychain.set("snw.refreshToken", "r1");
  files.set("/docs/snw-offline/me.json", "{}");
  keychainMode = "unreadable";
  const app = load();
  globalThis.fetch = healthy;
  await app.boot();
  assert.equal(app.session.getState().status, "guest");
  assert.equal(app.session.getState().tokens, null);
  assert.equal(keychain.size, 0, "the bad session is cleared");
  assert.equal(files.size, 0, "and its saved copies");
  assert.equal(app.wake.getState().phase, "awake");
});

test("a keychain that refuses even the clear still lands on Welcome", async () => {
  keychainMode = "broken";
  const app = load();
  globalThis.fetch = healthy;
  await app.boot();
  assert.equal(app.session.getState().status, "guest");
  assert.equal(app.wake.getState().phase, "awake");
});

test("a closed account at launch signs out and takes its report draft with it, though /me never answered", async () => {
  keychain.set("snw.accessToken", jwt("u1"));
  keychain.set("snw.refreshToken", "r1");
  files.set("/docs/snw-feedback-u1.json", JSON.stringify({ draft: { title: "Half-typed report" }, linked: null, seen: {} }));
  files.set("/docs/snw-feedback-u2.json", "{}");
  const app = load();
  const CLOSED = JSON.stringify({ success: false, statusCode: 401, code: "unauthenticated", message: "This account was closed. Sign in to reopen it", data: null, requestId: "R1" });
  globalThis.fetch = (async (url: string) =>
    String(url).endsWith("/snw/health") ? new Response(JSON.stringify({ ok: true }), { status: 200 }) : new Response(CLOSED, { status: 401 })) as typeof fetch;
  await app.boot();
  assert.equal(app.session.getState().status, "guest");
  assert.equal(files.has("/docs/snw-feedback-u1.json"), false, "the owner's draft is gone");
  assert.equal(files.has("/docs/snw-feedback-u2.json"), true, "another account's is left");
});

// The Triage screens leave for home unless canTriage, so the flag must be there by the time the
// session turns authed and the screens draw: a triager's deep link at launch stays on Triage.
test("canTriage from GET /me is set before the session turns authed, and false when /me doesn't say so", async () => {
  for (const [reply, expected] of [[{ user, canTriage: true }, true], [{ user, canTriage: false }, false], [{ user }, false]] as const) {
    keychain.set("snw.accessToken", jwt("u1"));
    keychain.set("snw.refreshToken", "r1");
    const app = load();
    globalThis.fetch = (async (url: string) =>
      String(url).endsWith("/snw/health")
        ? new Response(JSON.stringify({ ok: true }), { status: 200 })
        : new Response(JSON.stringify({ success: true, statusCode: 200, message: "ok", data: reply }), { status: 200 })) as typeof fetch;
    const atAuthed: boolean[] = [];
    const stop = app.session.subscribe((s, prev) => { if (s.status === "authed" && prev.status !== "authed") atAuthed.push(s.canTriage); });
    await app.boot();
    stop();
    assert.deepEqual(atAuthed, [expected], JSON.stringify(reply));
  }
});
