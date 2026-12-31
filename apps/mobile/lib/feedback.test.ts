import { test } from "node:test";
import assert from "node:assert/strict";
import type { IFeedback } from "@save-n-spend/types";
import {
  contextBody, contextItems, contextSummary, draftKey, failedRefs, followUpTitle, formErrors, groupReports, isUnseen,
  draftScreen, repliesLabel, reportBody, screenFromPath, statusLook, type DeviceFacts,
} from "./feedback";

const facts = (over: Partial<DeviceFacts> = {}): DeviceFacts => ({
  model: "iPhone 17 Pro", appVersion: "2.9.0", build: "28", os: "iOS 26.5",
  accountZone: "Asia/Kolkata", deviceZone: "Asia/Kolkata", fromPath: "/cash-flow",
  recentRefs: ["9QW4ZC", "3MHT7P"], privacyMode: true, wasOffline: false, ...over,
});

const report = (over: Partial<IFeedback> = {}): IFeedback => ({
  _id: "a1", ref: "F7K2QX", kind: "bug", title: "Calendar skips 31 Dec", body: "", screen: null, context: {},
  followsUp: null, crashRef: null, status: "received", fixedIn: null, reply: null, repliedAt: null,
  statusChangedAt: null, createdAt: "2026-12-26T10:00:00.000Z", ...over,
});

test("context: device model first, recent errors only for a bug, the zone pair only when they differ", () => {
  assert.deepEqual(contextItems(facts(), "bug").map((i) => i.key), ["model", "app", "os", "timeZone", "fromScreen", "recentRefs", "settings"]);
  assert.deepEqual(contextItems(facts(), "idea").map((i) => i.key), ["model", "app", "os", "timeZone", "fromScreen", "settings"]);
  assert.equal(contextItems(facts(), "bug").find((i) => i.key === "timeZone")!.value, "Asia/Kolkata");
  assert.equal(contextItems(facts({ deviceZone: "Europe/London" }), "bug").find((i) => i.key === "timeZone")!.value, "Account Asia/Kolkata · phone Europe/London");
  assert.equal(contextItems(facts(), "bug").find((i) => i.key === "fromScreen")!.value, "Cash flow");
  assert.equal(contextItems(facts(), "bug").find((i) => i.key === "recentRefs")!.value, "2 · Ref 9QW4ZC, Ref 3MHT7P");
  assert.ok(!contextItems(facts({ privacyMode: false }), "bug").some((i) => i.key === "settings"));
  assert.ok(!contextItems(facts({ model: null }), "bug").some((i) => i.key === "model"));
});

test("context body: unticked items are absent, never empty; no phone name or anything about money", () => {
  const all = contextBody(facts({ deviceZone: "Europe/London", wasOffline: true }), "bug", []);
  assert.deepEqual(all, {
    model: "iPhone 17 Pro", appVersion: "2.9.0", build: "28", os: "iOS 26.5", timeZone: "Asia/Kolkata",
    deviceTimeZone: "Europe/London", fromScreen: "/cash-flow", recentRefs: ["9QW4ZC", "3MHT7P"], privacyMode: true, offline: true,
  });
  const some = contextBody(facts(), "bug", ["model", "recentRefs", "settings"]);
  assert.deepEqual(Object.keys(some).sort(), ["appVersion", "build", "fromScreen", "os", "timeZone"]);
  assert.ok(!("deviceTimeZone" in contextBody(facts(), "bug", [])), "same zone: no pair");
  assert.ok(!("recentRefs" in contextBody(facts(), "idea", [])), "an idea carries no errors");
  assert.deepEqual(contextBody(facts(), "bug", ["model", "app", "os", "timeZone", "fromScreen", "recentRefs", "settings"]), {});
  const keys = Object.keys(all);
  for (const banned of ["deviceName", "pushToken", "amount", "balance", "account", "location"]) assert.ok(!keys.includes(banned), banned);
});

test("context summary: two items then a count", () => {
  assert.equal(contextSummary(facts(), "bug", []), "iPhone 17 Pro · 2.9.0 (28) · 5 more");
  assert.equal(contextSummary(facts(), "bug", ["recentRefs"]), "iPhone 17 Pro · 2.9.0 (28) · 4 more");
  assert.equal(contextSummary(facts(), "idea", []), "iPhone 17 Pro · 2.9.0 (28) · 4 more");
  assert.equal(contextSummary(facts(), "bug", ["model", "app", "os", "timeZone", "fromScreen", "recentRefs", "settings"]), "Nothing but your account");
});

test("form: title 3 to 100, a bug needs 10 characters of description, an idea doesn't", () => {
  assert.deepEqual(formErrors({ kind: "bug", title: "Chart broken", body: "doesn't work long enough" }), {});
  assert.ok(formErrors({ kind: "bug", title: "  Hi ", body: "x".repeat(20) }).title);
  assert.ok(formErrors({ kind: "bug", title: "x".repeat(101), body: "x".repeat(20) }).title);
  assert.match(formErrors({ kind: "bug", title: "Chart broken", body: "  short   " }).body!, /at least 10 characters/);
  assert.deepEqual(formErrors({ kind: "idea", title: "Dark widgets", body: "" }), {});
  assert.ok(formErrors({ kind: "idea", title: "Dark widgets", body: "x".repeat(2001) }).body);
  assert.ok(formErrors({ kind: "idea", title: "\u200b\u200b\u200b", body: "" }).title, "zero-width characters aren't a title");
  assert.ok(formErrors({ kind: "bug", title: "Chart broken", body: "Short\u200b\u200b\u200b\u200b\u200b" }).body);
});

test("recent errors: only calls the server answered with an error, newest three", () => {
  const entries = [
    { requestId: "EKA2KV", status: 0 }, { requestId: "9QW4ZC", status: 500 }, { requestId: "3MHT7P", status: 200 },
    { requestId: "RF9WDY", status: 0 }, { requestId: "7K2QXB", status: 404 }, { requestId: "offline", status: 400 },
    { requestId: "4ABCDE", status: 409 }, { requestId: "5BCDEF", status: 422 },
  ];
  assert.deepEqual(failedRefs(entries), ["9QW4ZC", "7K2QXB", "4ABCDE"]);
});

test("body: trimmed, and empty parts left out", () => {
  assert.deepEqual(reportBody({ kind: "idea", title: "  Dark widgets ", body: "  ", screen: null }, {}), { kind: "idea", title: "Dark widgets" });
  assert.deepEqual(
    reportBody({ kind: "bug", title: "Crash", body: " It closed on me ", screen: "budget", followsUp: "f1", crashRef: "7K2QXB" }, { os: "iOS 26.5" }),
    { kind: "bug", title: "Crash", body: "It closed on me", screen: "budget", context: { os: "iOS 26.5" }, followsUp: "f1", crashRef: "7K2QXB" },
  );
});

test("draft key: kept for the same body, even before anything was sent; a changed body gets a new one", () => {
  let n = 0;
  const make = () => `k${++n}`;
  const body = { kind: "idea" as const, title: "Dark widgets" };
  const first = draftKey({ key: "k0", signature: null }, body, make);
  assert.equal(first.key, "k0");
  assert.equal(draftKey(first, body, make).key, "k0");
  assert.equal(draftKey(first, { ...body, title: "Light widgets" }, make).key, "k1");
  assert.equal(draftKey({ key: null, signature: null }, body, make).key, "k2");
});

test("routes map to the screen picker's keys", () => {
  assert.equal(screenFromPath("/cash-flow"), "cashFlow");
  assert.equal(screenFromPath("/investment-detail?id=1"), "investments");
  assert.equal(screenFromPath("/trip-detail"), "trips");
  assert.equal(screenFromPath("/(tabs)/activity"), "activity");
  assert.equal(screenFromPath("/"), "home");
  assert.equal(screenFromPath("/help"), null);
  assert.equal(screenFromPath(null), null);
  // A crash on a screen the picker doesn't name still prefills one (gaps row 275).
  assert.equal(draftScreen("bug", "/crash-test", "7K2QXB"), "elsewhere");
  assert.equal(draftScreen("bug", "/diagnostics", "7K2QXB"), "elsewhere");
  assert.equal(draftScreen("bug", "/cash-flow", "7K2QXB"), "cashFlow");
  assert.equal(draftScreen("bug", "/help", null), null);
  assert.equal(draftScreen("idea", "/crash-test", "7K2QXB"), null);
});

test("statuses: labels and tones; an idea that ships is Added in", () => {
  assert.deepEqual(statusLook(report()), { label: "Received", tone: "neutral" });
  assert.deepEqual(statusLook(report({ status: "looking" })), { label: "Looking at it", tone: "info" });
  assert.deepEqual(statusLook(report({ status: "fixed", fixedIn: "2.9.1" })), { label: "Fixed in 2.9.1", tone: "success" });
  assert.deepEqual(statusLook(report({ kind: "idea", status: "fixed", fixedIn: "2.9.1" })), { label: "Added in 2.9.1", tone: "success" });
  assert.deepEqual(statusLook(report({ status: "wontDo" })), { label: "Won't do", tone: "warning" });
});

test("seen: a status change or reply not yet opened counts once; opening it clears it", () => {
  const changed = report({ _id: "b", status: "looking", statusChangedAt: "2026-12-27T10:00:00.000Z" });
  const replied = report({ _id: "c", reply: "Thanks", repliedAt: "2026-12-27T11:00:00.000Z", statusChangedAt: "2026-12-27T10:00:00.000Z" });
  assert.equal(isUnseen(report(), {}), false, "nothing happened to it yet");
  assert.equal(repliesLabel([report(), changed, replied], {}), "2 replies");
  assert.equal(repliesLabel([report(), changed, replied], { b: "2026-12-27T10:00:00.000Z" }), "1 reply");
  assert.equal(repliesLabel([replied], { c: "2026-12-27T10:00:00.000Z" }), "1 reply", "a reply after the status change is new again");
  assert.equal(repliesLabel([replied], { c: "2026-12-27T11:00:00.000Z" }), null);
});

test("grouping: open first, newest first; follow-up titles", () => {
  const { open, closed } = groupReports([
    report({ _id: "1", createdAt: "2026-12-20T00:00:00.000Z" }),
    report({ _id: "2", createdAt: "2026-12-22T00:00:00.000Z", status: "fixed" }),
    report({ _id: "3", createdAt: "2026-12-26T00:00:00.000Z", status: "looking" }),
    report({ _id: "4", createdAt: "2026-12-24T00:00:00.000Z", status: "wontDo" }),
  ]);
  assert.deepEqual(open.map((r) => r._id), ["3", "1"]);
  assert.deepEqual(closed.map((r) => r._id), ["4", "2"]);
  assert.equal(followUpTitle("Calendar skips 31 Dec"), "Re: Calendar skips 31 Dec");
  assert.equal(followUpTitle("Re: Calendar"), "Re: Calendar");
  assert.equal(followUpTitle("x".repeat(100)).length, 100);
});

test("a feedbackUpdate notification opens the report, or My reports without an id", async () => {
  const { routeFor, LOOK } = await import("./notifications");
  assert.equal(routeFor({ screen: "feedback", id: "6a0025e82e5c0588114cc336" }), "/report-detail?id=6a0025e82e5c0588114cc336");
  assert.equal(routeFor({ screen: "feedback" }), "/my-reports");
  assert.ok(LOOK.feedbackUpdate);
});
