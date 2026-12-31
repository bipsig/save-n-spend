import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR } from "../test/node";

const d = require("@/lib/diagnostics") as typeof import("@/lib/diagnostics");
type Row = import("@/lib/diagnostics").DiagRow;

const row = (over: Partial<Row>): Row => ({ requestId: "7K2QXB", source: "api", method: "GET", route: "/day", status: 200, durationMs: 120, message: null, at: "2026-12-29T07:30:00.000Z", ...over });

test("kindOf: no reply, a refusal, a server failure, an app error", () => {
  assert.equal(d.kindOf(row({ status: 0 })), "noReply");
  assert.equal(d.kindOf(row({ status: 400 })), "rejected");
  assert.equal(d.kindOf(row({ status: 503 })), "failed");
  assert.equal(d.kindOf(row({ source: "app", status: null })), "appError");
  assert.equal(d.kindOf(row({ status: 201 })), "ok");
  assert.equal(d.kindOf(row({ status: 304 })), "ok");
});

test("labels in plain words", () => {
  assert.equal(d.labelOf(row({})), "Loaded Today");
  assert.equal(d.labelOf(row({ method: "POST", route: "/meals", status: 0 })), "Couldn't save a meal");
  assert.equal(d.labelOf(row({ method: "PUT", route: "/weights/:day", status: 400 })), "Couldn't save your weight");
  assert.equal(d.labelOf(row({ method: "PUT", route: "/water/:day", status: 200 })), "Saved water");
  assert.equal(d.labelOf(row({ method: "DELETE", route: "/meals/:id", status: 204 })), "Deleted a meal");
  assert.equal(d.labelOf(row({ method: "PUT", route: "/my-foods/:key" })), "Saved your figure");
  assert.equal(d.labelOf(row({ method: "POST", route: "/auth/login", status: 401 })), "Couldn't sign in");
  assert.equal(d.labelOf(row({ route: "/exercises/:key/history" })), "Loaded an exercise's sessions", "SNW-120: not the exercise list");
  assert.equal(d.labelOf(row({ route: "/exercises/stats", status: 0 })), "Couldn't load your exercises");
  assert.equal(d.labelOf(row({ route: "/exercises" })), "Loaded the exercise list");
  assert.equal(d.labelOf(row({ source: "app", route: "/food", status: null })), "App error on Food");
  assert.equal(d.labelOf(row({ source: "app", route: "/crash-test", status: null })), "App error on crash test");
  assert.equal(d.labelOf(row({ source: "app", route: "/whats-new/[version]", status: null })), "App error on What's new");
  assert.equal(d.badgeOf(row({ status: 0 })), "No reply");
  assert.equal(d.badgeOf(row({ status: 503 })), "503");
  assert.equal(d.badgeOf(row({})), null);
  assert.equal(d.detailOf(row({ status: 0, message: "No response" })), "No connection, or the server is asleep");
});

test("every area snw-api mounts has a name, read from its router as text so nothing is imported", () => {
  const index = readFileSync(join(ROOT_DIR, "..", "snw-api", "src", "routes", "v1", "index.ts"), "utf8");
  const areas = [...index.matchAll(/router\.use\("\/([a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(areas.length >= 15);
  for (const area of areas) {
    const label = d.labelOf(row({ method: "GET", route: `/${area}` }));
    assert.doesNotMatch(label, /^GET /, area);
  }
});

test("the server's rows read like the phone's", () => {
  const api = d.fromServer({ requestId: "3MHT7P", source: "api", route: "GET /snw/api/v1/weights", status: 200, durationMs: 9, message: null, appVersion: "0.1.1", createdAt: "2026-12-29T07:30:00.000Z" });
  assert.deepEqual([api.method, api.route, api.at], ["GET", "/weights", "2026-12-29T07:30:00.000Z"]);
  const app = d.fromServer({ requestId: "Q2W9TA", source: "app", route: "/crash-test", status: null, durationMs: null, message: "Test crash", appVersion: "0.1.1", createdAt: "2026-12-29T07:30:00.000Z" });
  assert.deepEqual([app.source, app.method, app.route], ["app", null, "/crash-test"]);
});

test("today's summary counts calls in the account's zone, and a no-reply is never the slowest", () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const rows = [
    row({ durationMs: 100 }),
    row({ durationMs: 300, status: 400 }),
    row({ durationMs: 41_200 }),
    row({ durationMs: 60_000, status: 0 }),
    row({ source: "app", status: null, durationMs: null }),
    // 23:00 IST on the 28th: yesterday in Kolkata.
    row({ at: "2026-12-28T17:30:00.000Z" }),
  ];
  const s = d.summarise(rows, "Asia/Kolkata", now);
  assert.deepEqual([s.calls, s.failed, s.typical, s.slowest?.durationMs, s.waking], [4, 2, 300, 41_200, true]);
  assert.deepEqual(d.summarise([], "Asia/Kolkata", now), { calls: 0, failed: 0, typical: null, slowest: null, waking: false });
});

test("filters", () => {
  const rows = [row({}), row({ status: 500 }), row({ durationMs: 5000 }), row({ source: "app", status: null })];
  assert.equal(d.applyFilter(rows, "all").length, 4);
  assert.equal(d.applyFilter(rows, "failed").length, 1);
  assert.equal(d.applyFilter(rows, "slow").length, 1);
  assert.equal(d.applyFilter(rows, "app").length, 1);
});

test("the Failed chip and the Failed tile count the same rows: failed calls, not app errors", () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const rows = [row({}), row({ status: 401 }), row({ status: 0 }), row({ source: "app", status: null, durationMs: null })];
  assert.equal(d.applyFilter(rows, "failed").length, 2);
  assert.equal(d.summarise(rows, "Asia/Kolkata", now).failed, 2);
});

test("times and durations", () => {
  assert.equal(d.formatMs(85), "85 ms");
  assert.equal(d.formatMs(1940), "1.9 s");
  assert.equal(d.timeOf("2026-12-29T07:32:00.000Z", "Asia/Kolkata"), "13:02");
});
