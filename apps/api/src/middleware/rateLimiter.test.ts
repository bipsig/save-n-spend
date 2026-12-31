import { test } from "node:test";
import assert from "node:assert/strict";
import { authKey } from "./rateLimiter";

test("authKey: the IP plus the trimmed, lower-cased email; the IP alone without one", () => {
    assert.equal(authKey("203.0.113.5", { email: " Asha@Example.TEST " }), "203.0.113.5|asha@example.test");
    assert.equal(authKey("203.0.113.5", { email: "asha@example.test", password: "x" }), authKey("203.0.113.5", { email: "ASHA@example.test" }));
    for (const body of [undefined, {}, { email: "" }, { email: "  " }, { email: 42 }, "text"]) assert.equal(authKey("203.0.113.5", body), "203.0.113.5");
});
