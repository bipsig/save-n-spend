import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR, fake } from "../test/node";

fake("expo-file-system/legacy", { documentDirectory: "/docs/" });
fake("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} });

const n = require("@/lib/notice") as typeof import("@/lib/notice");
const { REQUEST_LOG_MAX } = require("@/store/requestLog") as typeof import("@/store/requestLog");

// snw-api's files, read as text so no import crosses (the boundary test forbids one).
const api = (...parts: string[]) => readFileSync(join(ROOT_DIR, "..", "snw-api", "src", ...parts), "utf8");

test("the log retention the policy states is the one snw-api applies", () => {
  const m = /LOG_RETENTION_SECONDS = ([\d\s*]+);/.exec(api("models", "RequestLog.ts"));
  assert.ok(m, "LOG_RETENTION_SECONDS not found");
  const seconds = m[1].split("*").map((x) => Number(x.trim())).reduce((a, b) => a * b, 1);
  assert.equal(seconds, n.LOG_RETENTION_DAYS * 24 * 60 * 60);
});

test("the notice version is snw-api's, still 1 (v1 edited in place, 29 Dec ruling)", () => {
  assert.match(api("constants.ts"), new RegExp(`CURRENT_NOTICE_VERSION = ${n.NOTICE_VERSION};`));
  assert.equal(n.NOTICE_VERSION, 1);
});

test("v1 names reports and the app's errors", () => {
  const kept = n.NOTICE_SECTIONS.find((s) => s.title === "What is kept")!.body;
  assert.match(kept, /Reports you send/);
  assert.match(kept, /errors the app hits/);
});

test("every number in the notice and the policy comes from a constant", () => {
  const allowed = new Set([n.LOG_RETENTION_DAYS, n.ANSWER_DAYS, n.MIN_AGE, n.PHONE_LOG_CALLS].map(String));
  for (const s of [...n.NOTICE_SECTIONS, ...n.POLICY_SECTIONS]) {
    for (const d of s.body.match(/\d+/g) ?? []) assert.ok(allowed.has(d), `${s.title}: ${d}`);
  }
  assert.equal(n.PHONE_LOG_CALLS, REQUEST_LOG_MAX);
  assert.match(readFileSync(join(ROOT_DIR, "app", "(auth)", "sign-up.tsx"), "utf8"), new RegExp(`I'm ${n.MIN_AGE} or older`));
});

test("the policy shows the notice's sections first, and opens signed out", () => {
  assert.ok(existsSync(join(ROOT_DIR, "app", "privacy-policy.tsx")));
  assert.ok(!existsSync(join(ROOT_DIR, "app", "(app)", "privacy-policy.tsx")), "under (app) it would redirect a signed-out user");
  const screen = readFileSync(join(ROOT_DIR, "app", "privacy-policy.tsx"), "utf8");
  assert.ok(screen.indexOf("sections={NOTICE_SECTIONS}") >= 0 && screen.indexOf("sections={NOTICE_SECTIONS}") < screen.indexOf("sections={POLICY_SECTIONS}"));
  assert.match(readFileSync(join(ROOT_DIR, "app", "(auth)", "welcome.tsx"), "utf8"), /\/privacy-policy/);
});

test("the notice no longer points at a Settings screen Snack n Sweat doesn't have", () => {
  for (const s of [...n.NOTICE_SECTIONS, ...n.POLICY_SECTIONS]) assert.doesNotMatch(s.body, /Settings >/, s.title);
});

test("Agree and continue goes back to the screen the notice took over, with its params, and only to an app path", () => {
  const back = n.noticeBack("/feedback", { kind: "bug", from: "/crash-test", crashRef: "8QPS8Y" });
  assert.equal(back, "/feedback?kind=bug&from=%2Fcrash-test&crashRef=8QPS8Y");
  assert.equal(n.afterNotice(back), back);
  assert.equal(n.noticeBack("/feedback", {}), "/feedback");
  assert.equal(n.noticeBack("/", {}), undefined);
  assert.equal(n.afterNotice(undefined), "/");
  for (const bad of ["https://example.com", "//example.com", "/notice", "/notice?back=/feedback", "/(app)/feedback", "feedback"]) assert.equal(n.afterNotice(bad), "/", bad);
});

test("a refused Send keeps the form as the way back when the layout renders again on /today before the notice", () => {
  // The order seen on the simulator: the form first, then the tabs' path once the stack is gone.
  let held = n.holdNoticeBack(null, n.noticeBack("/feedback", { from: "/more" }));
  held = n.holdNoticeBack(held, n.noticeBack("/today", {}));
  assert.equal(n.afterNotice(held.back), "/feedback?from=%2Fmore");
  assert.equal(n.holdNoticeBack(null, undefined).back, undefined);
  const layout = readFileSync(join(ROOT_DIR, "app", "(app)", "_layout.tsx"), "utf8");
  assert.match(layout, /holdNoticeBack\(noticeHold\.current, noticeBack\(pathname, params\)\)/);
  assert.match(layout, /if \(consentCurrent\) noticeHold\.current = null/);
});
