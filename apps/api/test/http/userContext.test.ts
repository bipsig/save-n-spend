import { before, test } from "node:test";
import assert from "node:assert/strict";
import User from "../../src/models/User";
import { useTestApi, type TestUser } from "../harness";

// The user document is read once per request, by protect; the zone and prefs a handler needs
// come from that read (utils/userZone.ts, gaps row 135).

const api = useTestApi();
let me: TestUser;

before(async () => {
    await api.ready();
    me = await api.user("context");
    assert.equal((await me.send("PATCH", "/users/me", { prefs: { timeZone: "America/New_York" } })).status, 200);
});

const userReads = async (path: string): Promise<number> => {
    const real = User.findById;
    let reads = 0;
    User.findById = function (this: typeof User, ...args: Parameters<typeof real>) {
        reads += 1;
        return real.apply(this, args);
    } as typeof real;
    try {
        const res = await me.send("GET", path);
        assert.equal(res.status, 200, res.text);
    } finally {
        User.findById = real;
    }
    return reads;
};

test("a zone-bucketed read reads the user once, in protect", async () => {
    assert.equal(await userReads("/insights?period=month"), 1);
    assert.equal(await userReads("/reviews?period=month"), 1);
    assert.equal(await userReads("/highlights"), 1);
    assert.equal(await userReads("/bills"), 1);
});
