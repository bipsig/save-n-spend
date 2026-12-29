import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

fake("react-native", { AppState: { addEventListener: () => ({ remove: () => {} }) } });
const { greetingFor, msUntilNextSlot, slotFor } = require("./greeting") as typeof import("./greeting");

test("the day splits into four slots on the device clock", () => {
  assert.equal(slotFor(4), "night");
  assert.equal(slotFor(5), "morning");
  assert.equal(slotFor(12), "afternoon");
  assert.equal(slotFor(17), "evening");
  assert.equal(slotFor(21), "night");
});

test("the same moment always greets the same way, and a Tuesday morning says morning", () => {
  const tuesday = new Date(2026, 11, 29, 8, 0);
  assert.equal(greetingFor(tuesday), greetingFor(new Date(2026, 11, 29, 11, 59)));
  assert.ok(["Good morning", "Rise and shine", "A fresh day"].includes(greetingFor(tuesday)));
});

test("the next refresh lands on the next slot start, or midnight", () => {
  assert.equal(msUntilNextSlot(new Date(2026, 11, 29, 11, 0)), 60 * 60 * 1000);
  assert.equal(msUntilNextSlot(new Date(2026, 11, 29, 23, 0)), 60 * 60 * 1000);
});
