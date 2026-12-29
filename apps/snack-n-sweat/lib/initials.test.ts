import { test } from "node:test";
import assert from "node:assert/strict";
import { initialsOf } from "./initials";

test("initials: two words, one word, an email, nothing", () => {
  assert.equal(initialsOf("Sagnik Das"), "SD");
  assert.equal(initialsOf("asha  rao  k"), "AR");
  assert.equal(initialsOf("Asha"), "A");
  assert.equal(initialsOf("m2check@example.com"), "M");
  assert.equal(initialsOf(""), "?");
  assert.equal(initialsOf(null), "?");
});
