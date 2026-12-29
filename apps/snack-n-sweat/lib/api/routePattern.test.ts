import { test } from "node:test";
import assert from "node:assert/strict";
import "../../test/node";

const { routePattern } = require("@/lib/api/routePattern") as typeof import("@/lib/api/routePattern");

// Every route snw-api serves, as the app sends it, and what the phone's log keeps of it.
const ROUTES: [string, string][] = [
  ["/status", "/status"],
  ["/auth/register", "/auth/register"],
  ["/auth/login", "/auth/login"],
  ["/auth/refresh", "/auth/refresh"],
  ["/auth/logout", "/auth/logout"],
  ["/auth/change-password", "/auth/change-password"],
  ["/me", "/me"],
  ["/consent", "/consent"],
  ["/goals", "/goals"],
  ["/day?date=2026-12-28", "/day"],
  ["/meals?from=2026-12-01&to=2026-12-28&page=2", "/meals"],
  ["/meals/6a76aa11bb22cc33dd44c688", "/meals/:id"],
  ["/usual-meals", "/usual-meals"],
  ["/usual-meals/6A76AA11BB22CC33DD44C688", "/usual-meals/:id"],
  ["/my-foods", "/my-foods"],
  ["/my-foods/masala%20dosa", "/my-foods/:key"],
  ["/my-foods/2026-12-28", "/my-foods/:key"],
  ["/workouts", "/workouts"],
  ["/workouts/6a76aa11bb22cc33dd44c688", "/workouts/:id"],
  ["/activities", "/activities"],
  ["/weights?range=3m", "/weights"],
  ["/weights/2026-12-28", "/weights/:day"],
  ["/water/2026-12-28", "/water/:day"],
  ["/foods", "/foods"],
  ["/export?format=csv", "/export"],
  ["/diagnostics/client-errors", "/diagnostics/client-errors"],
  ["/diagnostics/requests", "/diagnostics/requests"],
];

test("the log keeps a route's pattern: no query, id, dish or day", () => {
  for (const [path, pattern] of ROUTES) {
    assert.equal(routePattern(path), pattern, path);
    assert.doesNotMatch(routePattern(path), /\d{4}-\d{2}-\d{2}|[a-f0-9]{24}|\?|dosa/i, path);
  }
  assert.equal(routePattern("/meals/"), "/meals");
  assert.equal(routePattern(""), "/");
});
