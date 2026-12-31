import { before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi } from "../harness";
import { inBatches, REMINDER_BATCH, runReminders } from "../../src/jobs/reminderJob";

// How the hourly pass picks and walks its users (gaps row 137), over this file's own database.
// What each user is sent is in reminders.test.ts.

const api = useTestApi();

// Monday 1 June 2026, 18:15 in Kolkata (05:45 in Los Angeles).
const KOLKATA_EVENING = new Date("2026-06-01T12:45:00Z");
// Tuesday 2 June 2026, 19:00 in Los Angeles (07:30 in Kolkata).
const LA_EVENING = new Date("2026-06-02T02:00:00Z");
// 14:00 in Kolkata, 01:30 in Los Angeles.
const NOBODY = new Date("2026-06-01T08:30:00Z");

before(async () => {
    await api.ready();
    await api.user("tick-kol-1");
    await api.user("tick-kol-2");
    const la = await api.user("tick-la");
    assert.equal((await la.send("PATCH", "/users/me", { prefs: { timeZone: "America/Los_Angeles" } })).status, 200);
    // Set behind the API's back: a user stored before the field existed, one whose zone this
    // server can't read, and a closed account.
    const users = api.db().collection("users");
    const none = await api.user("tick-none");
    await users.updateOne({ _id: new ObjectId(none.id) }, { $unset: { "prefs.timeZone": 1 } });
    const odd = await api.user("tick-odd");
    await users.updateOne({ _id: new ObjectId(odd.id) }, { $set: { "prefs.timeZone": "Mars/Olympus" } });
    const closed = await api.user("tick-closed");
    await users.updateOne({ _id: new ObjectId(closed.id) }, { $set: { deactivatedAt: new Date() } });
});

test("a pass loads only the live users it is evening for; no zone or an unreadable one counts as the default", async () => {
    assert.deepEqual(await runReminders(KOLKATA_EVENING), { ran: true, users: 4 });
    assert.deepEqual(await runReminders(LA_EVENING), { ran: true, users: 1 });
    assert.deepEqual(await runReminders(NOBODY), { ran: true, users: 0 });
});

test("a pass that starts while one is running is skipped; the next one runs", async () => {
    const [first, second] = await Promise.all([runReminders(KOLKATA_EVENING), runReminders(KOLKATA_EVENING)]);
    assert.deepEqual([first, second], [{ ran: true, users: 4 }, { ran: false, users: 0 }]);
    assert.deepEqual(await runReminders(KOLKATA_EVENING), { ran: true, users: 4 });
});

test("inBatches: every item, at most the batch size at once, one batch after another", async () => {
    let inFlight = 0;
    let most = 0;
    const done: number[] = [];
    await inBatches([...Array(20).keys()], REMINDER_BATCH, async (n) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise((r) => setTimeout(r, 5 + (n % 3)));
        done.push(n);
        inFlight -= 1;
    });
    assert.equal(most, REMINDER_BATCH);
    assert.deepEqual([...done].sort((a, b) => a - b), [...Array(20).keys()]);
    assert.ok(done.slice(0, REMINDER_BATCH).every((n) => n < REMINDER_BATCH), "the first batch finishes before the second starts");
});
