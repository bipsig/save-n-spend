import "../env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { AppError } from "../../src/utils/AppError";
import { MESSAGES, styleProblems } from "../../src/utils/messages";
import { messageFor } from "../../src/schemas/errorMap";
import { defaultCode, toFailure } from "../../src/middleware/errorHandler";
import { routePattern } from "../../src/middleware/requestLogger";

const req = (originalUrl: string) => ({ originalUrl });

test("an AppError keeps its status and message, and takes a code from the status", () => {
    assert.deepEqual(toFailure(AppError.notFound("That meal doesn't exist any more"), req("/snw/api/v1/meals/x")), { status: 404, code: "not_found", message: "That meal doesn't exist any more" });
    assert.equal(toFailure(new AppError(401, "Wrong email or password"), req("/snw/api/v1/auth/login")).code, "invalid_credentials");
    assert.equal(toFailure(new AppError(401, "Please sign in again"), req("/snw/api/v1/me")).code, "unauthenticated");
    assert.equal(defaultCode(503, "/x"), "paused");
    assert.equal(defaultCode(403, "/x"), "consent_update_required");
});

test("library errors never reach the client", () => {
    const parse = toFailure(Object.assign(new SyntaxError("Unexpected token } in JSON"), { type: "entity.parse.failed" }), req("/snw/api/v1/meals"));
    assert.deepEqual([parse.status, parse.code, parse.message], [400, "invalid_json", MESSAGES.invalidJson]);
    const big = toFailure({ type: "entity.too.large", message: "request entity too large" }, req("/snw/api/v1/meals"));
    assert.deepEqual([big.status, big.code], [413, "body_too_large"]);
    const cast = toFailure({ name: "CastError", kind: "ObjectId", value: "nope", message: "Cast to ObjectId failed" }, req("/snw/api/v1/workouts/nope"));
    assert.deepEqual([cast.status, cast.code, cast.message], [404, "not_found", "That workout doesn't exist any more"]);
    const dup = toFailure({ code: 11000, message: "E11000 duplicate key error collection: snack-n-sweat-dev.snw_users index: email_1 dup key: { email: \"a@b.c\" }" }, req("/snw/api/v1/auth/register"));
    assert.deepEqual([dup.status, dup.code, dup.message], [409, "duplicate", MESSAGES.duplicateGeneric]);
    assert.doesNotMatch(dup.logMessage ?? "", /@/);
    const boom = toFailure(new Error("socket hang up"), req("/snw/api/v1/day"));
    assert.deepEqual([boom.status, boom.code, boom.message], [500, "internal", MESSAGES.internal]);
});

test("every fixed message and error-map sentence follows the message rules", () => {
    for (const [k, m] of Object.entries(MESSAGES)) assert.deepEqual(styleProblems(m), [], k);
    const issues = [
        { code: "invalid_type", path: ["email"], input: undefined },
        { code: "invalid_type", path: ["items", 0, "grams"], input: "x", expected: "number" },
        { code: "too_small", path: ["password"], origin: "string", minimum: 8 },
        { code: "too_big", path: ["items"], origin: "array", maximum: 20 },
        { code: "too_big", path: ["weightG"], origin: "number", maximum: 400000 },
        { code: "invalid_format", path: ["email"], format: "email" },
        { code: "invalid_value", path: ["slot"] },
        { code: "unrecognized_keys", path: [] },
        { code: "custom", path: ["somethingNew"] },
    ];
    for (const i of issues) assert.deepEqual(styleProblems(messageFor(i)), [], JSON.stringify(i));
    assert.equal(messageFor({ code: "invalid_type", path: ["email"], input: undefined }), "Email is required");
});

test("the log's route pattern drops ids, dish keys, day keys and the query", () => {
    assert.equal(routePattern("/snw/api/v1/meals/6a76aa11bb22cc33dd44c688?x=1"), "/snw/api/v1/meals/:id");
    assert.equal(routePattern("/snw/api/v1/my-foods/masala%20dosa"), "/snw/api/v1/my-foods/:key");
    assert.equal(routePattern("/snw/api/v1/weights/2026-12-28/"), "/snw/api/v1/weights/:day");
    assert.equal(routePattern("/snw/api/v1/water/2026-12-28"), "/snw/api/v1/water/:day");
    assert.equal(routePattern("/snw/api/v1/exercises/m:k3j9x0a1b2/history?from=2026-01-01&to=2026-12-31"), "/snw/api/v1/exercises/:key/history");
    assert.equal(routePattern("/snw/api/v1/exercises/stats"), "/snw/api/v1/exercises/stats");
    assert.equal(routePattern("/snw/api/v1/routines/6a76aa11bb22cc33dd44c688"), "/snw/api/v1/routines/:id");
});
