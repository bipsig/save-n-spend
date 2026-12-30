import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR, fake } from "../test/node";

fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });

const h = require("@/lib/help") as typeof import("@/lib/help");
const { ANSWER_DAYS } = require("@/lib/notice") as typeof import("@/lib/notice");
const { PEEK_MS } = require("@/store/settings") as typeof import("@/store/settings");
const { MAX_ITEMS } = require("@/lib/outboxPolicy") as typeof import("@/lib/outboxPolicy");

const api = (...parts: string[]) => readFileSync(join(ROOT_DIR, "..", "snw-api", "src", ...parts), "utf8");

test("every number in an answer comes from a constant", () => {
  const allowed = new Set([h.KCAL_BASIS_GRAMS, h.COMPENDIUM_YEAR, PEEK_MS / 1000, ANSWER_DAYS, MAX_ITEMS].map(String));
  for (const item of h.HELP_ITEMS) {
    for (const d of `${item.question} ${item.answer}`.match(/\d+/g) ?? []) assert.ok(allowed.has(d), `${item.question}: ${d}`);
  }
});

test("the streak answer is the server's rule: today counts once logged, else it runs to yesterday", () => {
  assert.match(api("services", "dayService.ts"), /days\.has\(date\) \? date : addDays\(date, -1\)/);
  const answer = h.HELP_ITEMS.find((i) => i.question.includes("streak"))!.answer;
  assert.match(answer, /at least one meal/);
  assert.match(answer, /runs to yesterday/);
});

test("the burned answer names the Compendium edition the server reads", () => {
  assert.match(api("data", "activities.v1.json"), new RegExp(String(h.COMPENDIUM_YEAR)));
  assert.match(h.HELP_ITEMS.find((i) => i.question.includes("burned"))!.answer, /never taken off your daily target/);
});

test("the weekly review answer is the server's rule: logged days only, four weeks back for weight", () => {
  const math = api("services", "weekMath.ts");
  assert.match(math, /PREVIOUS_WEIGH_IN_DAYS = 28;/);
  assert.match(math, /d\.meals > 0/);
  const answer = h.HELP_ITEMS.find((i) => i.question.includes("weekly review"))!.answer;
  assert.match(answer, /only the days with a meal logged/);
  assert.match(answer, /up to four weeks/);
});

test("the source tags the help explains are the ones the app shows", () => {
  const items = readFileSync(join(ROOT_DIR, "lib", "food", "items.ts"), "utf8");
  for (const tag of ["Recipe estimate", "Your figure"]) assert.match(items, new RegExp(`'${tag}'`));
});

test("no advice words, and every question is a question", () => {
  for (const item of h.HELP_ITEMS) {
    assert.match(item.question, /\?$/);
    assert.doesNotMatch(item.answer, /\b(should|healthy|ideal|recommend)\b/i, item.question);
  }
});
