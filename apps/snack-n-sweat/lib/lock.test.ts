import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// The phone's answers, changed per test.
const phone = { hardware: true, enrolled: true, types: [2] as number[], passes: true, throws: false };
fake("expo-local-authentication", {
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  hasHardwareAsync: async () => phone.hardware,
  isEnrolledAsync: async () => phone.enrolled,
  supportedAuthenticationTypesAsync: async () => phone.types,
  authenticateAsync: async (opts: { disableDeviceFallback: boolean }) => {
    if (phone.throws) throw new Error("not available");
    assert.equal(opts.disableDeviceFallback, false, "the passcode fallback stays on");
    return { success: phone.passes };
  },
});
const { authenticate, lockAtBoot, lockCapability } = require("@/lib/lock") as typeof import("@/lib/lock");
const { shouldLock } = require("@/store/appLock") as typeof import("@/store/appLock");
const { coversScreen } = require("@/lib/appCover") as typeof import("@/lib/appCover");

test("away at least the delay locks; Immediately locks on any trip out", () => {
  assert.equal(shouldLock(59.9, 60), false);
  assert.equal(shouldLock(60, 60), true);
  assert.equal(shouldLock(0.2, 0), true);
  assert.equal(shouldLock(299, 300), false);
});

test("the launch decision waits for the settings and the saved session, then locks only when on and signed in", () => {
  const on = { settingsHydrated: true, status: "authed" as const, hasTokens: true, appLock: true };
  assert.equal(lockAtBoot(on), true);
  assert.equal(lockAtBoot({ ...on, settingsHydrated: false }), null);
  assert.equal(lockAtBoot({ ...on, status: "loading", hasTokens: false }), null);
  // A cold server: GET /me hasn't answered, but saved tokens mean signed in, so lock first.
  assert.equal(lockAtBoot({ ...on, status: "loading" }), true);
  assert.equal(lockAtBoot({ ...on, appLock: false }), false);
  assert.equal(lockAtBoot({ ...on, status: "guest", hasTokens: false }), false);
});

test("the cover shows whenever someone is signed in, never behind a prompt (ruling Q10)", () => {
  for (const next of ["inactive", "background"] as const) {
    assert.equal(coversScreen(next, { signedIn: true, prompting: false }), true, next);
    assert.equal(coversScreen(next, { signedIn: true, prompting: true }), false, next);
    assert.equal(coversScreen(next, { signedIn: false, prompting: false }), false, next);
  }
  assert.equal(coversScreen("active", { signedIn: true, prompting: false }), false);
});

test("the row's sub-line says what the phone offers, and why not when it can't", async () => {
  Object.assign(phone, { hardware: true, enrolled: true, types: [2] });
  assert.deepEqual(await lockCapability(), { available: true, label: "Face ID on open" });
  phone.types = [1];
  assert.equal((await lockCapability()).label, "Touch ID on open");
  phone.types = [];
  assert.equal((await lockCapability()).label, "Passcode on open");
  phone.enrolled = false;
  assert.deepEqual(await lockCapability(), { available: false, label: "Set up Face ID or a passcode first" });
  phone.hardware = false;
  assert.equal((await lockCapability()).available, false);
});

test("authenticate answers only yes or no, and a failure to ask is a no", async () => {
  phone.passes = true;
  assert.equal(await authenticate("Unlock Snack n Sweat"), true);
  phone.passes = false;
  assert.equal(await authenticate("Unlock Snack n Sweat"), false);
  phone.throws = true;
  assert.equal(await authenticate("Unlock Snack n Sweat"), false);
});
