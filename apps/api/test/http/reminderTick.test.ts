import { before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi } from "../harness";
import User from "../../src/models/User";
import { inBatches, PASS_HOLD_MS, REMINDER_BATCH, runReminders } from "../../src/jobs/reminderJob";

// How the hourly pass picks and walks its users (gaps row 137), over this file's own database.
// What each user is sent is in reminders.test.ts.

const api = useTestApi();

// Monday 1 June 2026, 18:15 in Kolkata (05:45 in Los Angeles).
const KOLKATA_EVENING = new Date("2026-06-01T12:45:00Z");
// Tuesday 2 June 2026, 19:00 in Los Angeles (07:30 in Kolkata).
const LA_EVENING = new Date("2026-06-02T02:00:00Z");
// 14:00 in Kolkata, 01:30 in Los Angeles.
const NOBODY = new Date("2026-06-01T08:30:00Z");

/** Counts the user lists the job reads and the users in them, whatever it returns. */
const watchUserReads = (t: TestContext) => {
    const seen = { reads: 0, loaded: 0 };
    const find = User.find.bind(User) as (...a: unknown[]) => { exec: (...e: unknown[]) => Promise<unknown> };
    t.mock.method(User, "find", (...a: unknown[]) => {
        const query = find(...a);
        const exec = query.exec.bind(query);
        query.exec = async (...e: unknown[]) => {
            const found = await exec(...e);
            seen.reads += 1;
            seen.loaded += Array.isArray(found) ? found.length : 0;
            return found;
        };
        return query;
    });
    return seen;
};

const minutesAfter = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000);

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

test("a pass loads only the live users it is evening for; no zone or an unreadable one counts as the default", async (t) => {
    // What was read is checked before what was returned, so the test fails on the behaviour.
    const seen = watchUserReads(t);
    const nobody = await runReminders(NOBODY);
    assert.equal(seen.loaded, 0, "evening nowhere: no user is loaded");
    const kolkata = await runReminders(KOLKATA_EVENING);
    assert.equal(seen.loaded, 4, "the closed account and the morning one are never read");
    const la = await runReminders(LA_EVENING);
    assert.equal(seen.loaded, 5);
    assert.deepEqual([nobody, kolkata, la], [{ ran: true, users: 0 }, { ran: true, users: 4 }, { ran: true, users: 1 }]);
});

test("a pass that starts while one is running is skipped; the next one runs", async (t) => {
    const seen = watchUserReads(t);
    const [first, second] = await Promise.all([runReminders(KOLKATA_EVENING), runReminders(KOLKATA_EVENING)]);
    assert.equal(seen.reads, 1, "two overlapping passes read the users once");
    assert.deepEqual([first, second], [{ ran: true, users: 4 }, { ran: false, users: 0 }]);
    assert.deepEqual(await runReminders(KOLKATA_EVENING), { ran: true, users: 4 });
    assert.equal(seen.reads, 2);
});

test("a pass that hangs holds the next one out for PASS_HOLD_MS only, then a new pass runs", async (t) => {
    // Each pass marked to hang waits on its zone read until released.
    const held: ((zones: string[]) => void)[] = [];
    let hangNext = true;
    const distinct = User.distinct.bind(User) as (...a: unknown[]) => unknown;
    t.mock.method(User, "distinct", (...a: unknown[]) => {
        if (!hangNext) return distinct(...a);
        hangNext = false;
        return new Promise<string[]>((resolve) => { held.push(resolve); });
    });
    const hold = PASS_HOLD_MS / 60_000;

    const stuck = runReminders(KOLKATA_EVENING);
    assert.deepEqual(await runReminders(minutesAfter(KOLKATA_EVENING, 10)), { ran: false, users: 0 }, "still within the hold");

    hangNext = true;
    const newer = runReminders(minutesAfter(KOLKATA_EVENING, hold + 1));
    assert.equal(held.length, 2, "past the hold a new pass starts while the stuck one still hangs");

    // The stuck pass ending late doesn't clear the newer pass's hold.
    held[0]([]);
    await stuck;
    assert.deepEqual(await runReminders(minutesAfter(KOLKATA_EVENING, hold + 2)), { ran: false, users: 0 });

    held[1](await (distinct("prefs.timeZone", { deactivatedAt: null }) as Promise<string[]>));
    assert.deepEqual(await newer, { ran: true, users: 4 });
    assert.deepEqual(await runReminders(minutesAfter(KOLKATA_EVENING, hold + 3)), { ran: true, users: 4 }, "and once it ends, the next pass runs");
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
