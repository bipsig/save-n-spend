import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { useTestApi } from "./harness";
import { resetClock, setClock } from "./http/readHelpers";

// Gaps rows 256 and 277: a heartbeat that lands while a test has frozen the clock in the past
// must not leave Mongoose reading the connection as disconnected (see keepHeartbeatOnRealClock).

const api = useTestApi();
after(resetClock);

before(async () => {
    await api.ready();
});

test("a heartbeat under a clock frozen months back leaves the connection usable", async () => {
    setClock("2026-01-15T06:30:00Z");
    mongoose.connection.getClient().emit("serverHeartbeatSucceeded", { connectionId: "test", duration: 1, reply: {}, awaited: false });
    assert.equal(mongoose.connection.readyState, mongoose.ConnectionStates.connected);
    const u = await api.user("heartbeat");
    const r = await u.send("GET", "/accounts");
    assert.equal(r.status, 200, r.text);
});
