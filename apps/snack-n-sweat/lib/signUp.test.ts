import { test } from "node:test";
import assert from "node:assert/strict";
import "../test/node";
import { canSignIn, canSignUp, emailProblem, loginBody, passwordProblem, registerBody, type SignUpFields } from "./signUp";
import { NOTICE_VERSION, consentCurrentFor } from "./notice";

const filled: SignUpFields = { email: "asha@example.com", password: "correct horse 9", name: "", adult: true, agree: true };

test("Create account stays off until both boxes are ticked", () => {
  assert.equal(canSignUp(filled), true);
  assert.equal(canSignUp({ ...filled, adult: false }), false);
  assert.equal(canSignUp({ ...filled, agree: false }), false);
  assert.equal(canSignUp({ ...filled, adult: false, agree: false }), false);
});

test("Create account stays off until the fields are valid", () => {
  assert.equal(canSignUp({ ...filled, email: "" }), false);
  assert.equal(canSignUp({ ...filled, email: "asha@example" }), false);
  assert.equal(canSignUp({ ...filled, password: "short" }), false);
  assert.equal(canSignUp({ ...filled, password: "x".repeat(129) }), false);
  assert.equal(canSignUp({ ...filled, name: "x".repeat(61) }), false);
});

test("field messages match the server's, and an empty field says nothing yet", () => {
  assert.equal(emailProblem(""), null);
  assert.equal(emailProblem("not an email"), "That email doesn't look right");
  assert.equal(passwordProblem(""), null);
  assert.equal(passwordProblem("1234567"), "Password needs at least 8 characters");
});

test("the register body carries the current notice, both ticks and the phone's zone", () => {
  const body = registerBody({ ...filled, email: "  Asha@Example.com ", name: "  Asha " }, "Asia/Kolkata");
  assert.deepEqual(body, {
    email: "asha@example.com",
    password: "correct horse 9",
    name: "Asha",
    timeZone: "Asia/Kolkata",
    consent: { noticeVersion: NOTICE_VERSION, adult: true, agree: true },
  });
  assert.equal("name" in registerBody(filled, "Asia/Kolkata"), false);
});

test("sign-in needs an email and any password; the email is sent trimmed and lower case", () => {
  assert.equal(canSignIn("asha@example.com", "x"), true);
  assert.equal(canSignIn("asha@example.com", ""), false);
  assert.deepEqual(loginBody(" Asha@Example.com", "pw"), { email: "asha@example.com", password: "pw" });
});

test("a user is current when they agreed to this notice or a later one", () => {
  assert.equal(consentCurrentFor(NOTICE_VERSION), true);
  assert.equal(consentCurrentFor(NOTICE_VERSION - 1), false);
});
