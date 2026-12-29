import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fake, ROOT_DIR } from "../test/node";

// A file system in memory, so the draft store runs under node.
const files = new Map<string, string>();
fake("expo-file-system/legacy", {
  documentDirectory: "file:///docs/",
  readAsStringAsync: async (uri: string) => {
    const text = files.get(uri);
    if (text === undefined) throw new Error("no file");
    return text;
  },
  writeAsStringAsync: async (uri: string, text: string) => { files.set(uri, text); },
  deleteAsync: async (uri: string) => { files.delete(uri); },
});

const f = require("@/lib/feedback") as typeof import("@/lib/feedback");
const store = require("@/store/feedback") as typeof import("@/store/feedback");
type Facts = import("@/lib/feedback").DeviceFacts;
type Report = import("@/lib/api/contract").Report;

const facts = (over: Partial<Facts> = {}): Facts => ({
  model: "iPhone 17", appVersion: "0.2.0", build: "5", osVersion: "26.5", accountZone: "Asia/Kolkata", deviceZone: "Asia/Kolkata",
  fromPath: "/today", recentRefs: ["9QW4ZC", "3MHT7P"], privacyMode: true, wasOffline: false, ...over,
});

test("the sheet lists what the mockup lists, and recent errors only with a bug", () => {
  assert.deepEqual(f.contextItems(facts(), "bug"), [
    { key: "model", label: "Device", value: "iPhone 17" },
    { key: "app", label: "App", value: "0.2.0 (5)" },
    { key: "os", label: "iOS", value: "26.5" },
    { key: "timeZone", label: "Time zone", value: "Asia/Kolkata" },
    { key: "fromScreen", label: "From", value: "Today" },
    { key: "recentRefs", label: "Recent errors", value: "2 · Ref 9QW4ZC, 3MHT7P" },
    { key: "settings", label: "Privacy mode", value: "On" },
  ]);
  assert.ok(!f.contextItems(facts(), "idea").some((i) => i.key === "recentRefs"));
  assert.equal(f.contextItems(facts({ deviceZone: "Europe/London" }), "bug")[3].value, "Asia/Kolkata · phone Europe/London");
  assert.equal(f.contextSummary(facts(), "bug", []), "iPhone 17 · 0.2.0 (5) · 5 more");
});

test("an unticked item is left out of the body entirely, and the body never carries a figure or a food", () => {
  const all = f.contextBody(facts({ wasOffline: true }), "bug", []);
  assert.deepEqual(all, {
    model: "iPhone 17", appVersion: "0.2.0", build: "5", os: "iOS 26.5", timeZone: "Asia/Kolkata", fromScreen: "/today",
    recentRefs: ["9QW4ZC", "3MHT7P"], privacyMode: true, offline: true,
  });
  const some = f.contextBody(facts(), "bug", ["model", "recentRefs", "settings", "timeZone"]);
  assert.deepEqual(Object.keys(some).sort(), ["appVersion", "build", "fromScreen", "os"]);
  assert.equal(f.contextSummary(facts(), "bug", ["model", "app", "os", "timeZone", "fromScreen", "recentRefs", "settings"]), "Nothing but your account");
  // The DeviceFacts shape has no field for a meal, a figure or the phone's name, so the body can't either.
  assert.deepEqual(Object.keys(facts()).sort(), ["accountZone", "appVersion", "build", "deviceZone", "fromPath", "model", "osVersion", "privacyMode", "recentRefs", "wasOffline"]);
});

test("the screen comes from the route pattern the form was opened from", () => {
  const cases: [string | null, string | null][] = [
    ["/today", "today"], ["/", "today"], ["/food", "food"], ["/progress", "progress"], ["/more", "more"],
    ["/food-entry", "addMeal"], ["/dish-picker", "dishPicker"], ["/workout-entry", "workout"], ["/add-weight", "weight"],
    ["/goals", "goals"], ["/goals-setup", "goals"], ["/account", "account"], ["/change-password", "account"], ["/time-zone", "account"],
    ["/sign-in", "signIn"], ["/welcome", "signIn"], ["/help", null], ["/whats-new/[version]", null], [null, null],
  ];
  for (const [path, screen] of cases) assert.equal(f.screenFromPath(path), screen, String(path));
  // Every screen the picker lists is one the server takes.
  const server = readFileSync(join(ROOT_DIR, "../snw-api/src/schemas/feedbackSchema.ts"), "utf8");
  for (const s of f.SCREENS) assert.ok(server.includes(`"${s.key}"`), s.key);
});

test("a crash's Report this always names a screen; a plain open leaves an unnamed one empty", () => {
  assert.equal(f.draftScreen("bug", "/crash-test", "8QPS8Y"), "elsewhere");
  assert.equal(f.draftScreen("bug", "/food", "8QPS8Y"), "food");
  assert.equal(f.draftScreen("bug", "/help", null), null);
  assert.equal(f.draftScreen("bug", "/more", null), "more");
  assert.equal(f.draftScreen("idea", "/crash-test", "8QPS8Y"), null);
});

test("form rules count what you can see, as the server does", () => {
  assert.deepEqual(f.formErrors({ kind: "bug", title: "Water", body: "It went back by one." }), {});
  assert.ok(f.formErrors({ kind: "bug", title: "\u200b\u200bab", body: "It went back by one." }).title);
  assert.ok(f.formErrors({ kind: "bug", title: "Water", body: "broken" }).body);
  assert.deepEqual(f.formErrors({ kind: "idea", title: "Protein", body: "" }), {});
  assert.equal(f.counter("x".repeat(80), 100, 80), "80 / 100");
  assert.equal(f.counter("x".repeat(79), 100, 80), null);
});

test("recent errors are the last three Refs the server answered with a failure", () => {
  const log = [
    { requestId: "AAAA22", status: 0 }, { requestId: "BBBB22", status: 500 }, { requestId: "CCCC22", status: 200 },
    { requestId: "DDDD22", status: 404 }, { requestId: "EEEE22", status: 429 }, { requestId: "FFFF22", status: 400 },
  ];
  assert.deepEqual(f.failedRefs(log), ["BBBB22", "DDDD22", "EEEE22"]);
});

test("a draft keeps its key until the body changes", () => {
  const body = f.reportBody({ kind: "bug", title: " Water ", body: " went back by one ", screen: "today" }, {});
  assert.deepEqual(body, { kind: "bug", title: "Water", body: "went back by one", screen: "today" });
  const first = f.draftKey({ key: "k1", signature: null }, body, () => "k2");
  assert.deepEqual(first.key, "k1");
  assert.equal(f.draftKey(first, body, () => "k2").key, "k1");
  assert.equal(f.draftKey(first, { ...body, title: "Water count" }, () => "k2").key, "k2");
});

const report = (over: Partial<Report> = {}): Report => ({
  _id: "a1", ref: "F7K2QX", kind: "bug", title: "Water", body: "", screen: "today", context: {}, followsUp: null, crashRef: null,
  status: "received", fixedIn: null, reply: null, repliedAt: null, statusChangedAt: null, createdAt: "2026-12-29T10:00:00.000Z", ...over,
});

test("badges, the dot and More's reply line", () => {
  assert.deepEqual(f.statusLook(report({ status: "fixed", fixedIn: "0.2.1" })), { label: "Fixed in 0.2.1", tone: "success" });
  assert.equal(f.statusLook(report({ kind: "idea", status: "fixed", fixedIn: "0.2.1" })).label, "Added in 0.2.1");
  assert.deepEqual(f.statusLook(report({ status: "wontDo" })), { label: "Won't do", tone: "warning" });
  assert.equal(f.statusLook(report({ status: "looking" })).label, "Looking at it");
  const changed = report({ statusChangedAt: "2026-12-30T01:00:00.000Z", repliedAt: "2026-12-30T02:00:00.000Z" });
  assert.equal(f.changeStamp(changed), "2026-12-30T02:00:00.000Z");
  assert.equal(f.isUnseen(report(), {}), false, "nothing changed yet");
  assert.equal(f.isUnseen(changed, {}), true);
  assert.equal(f.isUnseen(changed, { a1: "2026-12-30T02:00:00.000Z" }), false);
  assert.equal(f.repliesLabel([changed, { ...changed, _id: "a2" }], {}), "2 replies");
  assert.equal(f.repliesLabel([changed], {}), "1 reply");
  assert.equal(f.repliesLabel([report()], {}), null);
  const { open, closed } = f.groupReports([report({ _id: "old" }), report({ _id: "new", createdAt: "2026-12-30T10:00:00.000Z" }), report({ _id: "done", status: "fixed" })]);
  assert.deepEqual([open.map((r) => r._id), closed.map((r) => r._id)], [["new", "old"], ["done"]]);
  assert.equal(f.followUpTitle("Water"), "Re: Water");
  assert.equal(f.followUpTitle("Re: Water"), "Re: Water");
});

test("dates are cut in the account's zone, and a ticket reads as its row number", () => {
  assert.equal(f.shortDay("2026-12-29T20:00:00.000Z", "Asia/Kolkata"), "30 Dec");
  assert.equal(f.shortDay("2026-12-29T20:00:00.000Z", "America/New_York"), "29 Dec");
  assert.equal(f.ticketNumber("SNW-62"), 62);
  assert.equal(f.ticketNumber(" snw-7 "), 7);
  assert.equal(f.ticketNumber(""), null);
  assert.equal(f.ticketNumber("SNS-62"), undefined);
});

test("the draft is kept per account on the phone and goes on sign-out", async () => {
  const s = store.useFeedbackStore;
  await s.getState().hydrate("u1");
  const draft = { kind: "bug" as const, title: "Water", body: "", screen: null, unticked: [], followsUp: null, crashRef: null, key: "k1", signature: null };
  s.getState().saveDraft(draft);
  s.getState().markSeen("a1", "2026-12-30T02:00:00.000Z");
  s.getState().clearDraft("linked"); // writes at once
  const saved = JSON.parse(files.get("file:///docs/snw-feedback-u1.json")!);
  assert.deepEqual([saved.draft.title, saved.seen.a1], ["Water", "2026-12-30T02:00:00.000Z"]);
  await store.clearFeedbackFor("u1");
  assert.equal(files.has("file:///docs/snw-feedback-u1.json"), false);
  assert.deepEqual([s.getState().draft, s.getState().seen], [null, {}]);
});
