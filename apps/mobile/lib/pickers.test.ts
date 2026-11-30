import { after, test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/pickers.test.ts
//
// The date pickers with the phone in one zone and the account in another (gaps rows 228, 58).
// `process.env.TZ` is the phone's zone: the native picker hands back a Date whose LOCAL fields
// are the wheels, so these run with TZ set to each phone zone in turn.

const session = { user: { prefs: { timeZone: "Asia/Kolkata" } } };
fake("@/store/session", { useSession: { getState: () => session } });
const date = require("./date") as typeof import("./date");

const PHONE_BEFORE = process.env.TZ;
after(() => { if (PHONE_BEFORE === undefined) delete process.env.TZ; else process.env.TZ = PHONE_BEFORE; });

const PHONES = ["Asia/Kolkata", "Europe/London", "America/Los_Angeles", "Pacific/Auckland", "Pacific/Kiritimati"];
const ACCOUNTS = PHONES;
const wheels = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

/** Midnight of `day` in `zone`, as 2.8.8 stored a bill's due day. */
const midnight = (day: string, zone: string): string => {
  const { instantInZone } = require("./zone") as typeof import("./zone");
  const [y, m, d] = day.split("-").map(Number);
  return instantInZone(zone, y, m, d).toISOString();
};

test("the phone's zone really changes under TZ", () => {
  process.env.TZ = "America/Los_Angeles";
  assert.equal(new Date("2026-12-31T16:45:00Z").getHours(), 8);
  process.env.TZ = "Pacific/Kiritimati";
  assert.equal(new Date("2026-12-31T16:45:00Z").getDate(), 1);
});

test("the 2.8.8 picker opened a bill due 1 Dec (Kolkata) on 30 Nov in London: this one does not", () => {
  process.env.TZ = "Europe/London";
  session.user.prefs.timeZone = "Asia/Kolkata";
  const stored = "2026-11-30T18:30:00.000Z";
  assert.deepEqual(wheels(new Date(stored)), [2026, 11, 30], "what 2.8.8 showed");
  assert.deepEqual(wheels(date.dayToPicker(stored)), [2026, 12, 1]);
});

test("a stored day opens on that day and saves unchanged, in every phone and account zone", () => {
  for (const phone of PHONES) {
    process.env.TZ = phone;
    for (const account of ACCOUNTS) {
      session.user.prefs.timeZone = account;
      for (const day of ["2026-12-01", "2027-02-28", "2028-02-29", "2026-12-31", "2027-01-01"]) {
        const label = `phone ${phone}, account ${account}, ${day}`;
        // 2.8.9 sends the day; older bills hold an instant at the account's midnight.
        for (const stored of [day, midnight(day, account)]) {
          const shown = date.dayToPicker(stored);
          assert.deepEqual(wheels(shown), day.split("-").map(Number), label);
          assert.equal(date.pickerToDay(shown), day, label);
        }
      }
    }
  }
});

test("picking another day never carries the phone's hour into the day saved", () => {
  for (const phone of PHONES) {
    process.env.TZ = phone;
    session.user.prefs.timeZone = "Asia/Kolkata";
    // The wheels moved to the 31st late in the phone's evening: still the 31st.
    assert.equal(date.pickerToDay(new Date(2026, 11, 31, 23, 45)), "2026-12-31", phone);
    assert.equal(date.pickerToDay(new Date(2027, 1, 28, 0, 5)), "2027-02-28", phone);
  }
});

test("today's floor is the account's today, whatever the phone's", () => {
  const { mock } = require("node:test") as typeof import("node:test");
  // 23:30 on 31 Dec in London is already 1 Jan in Kolkata and still 31 Dec in LA.
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T23:30:00Z") });
  try {
    process.env.TZ = "Europe/London";
    session.user.prefs.timeZone = "Asia/Kolkata";
    assert.deepEqual(wheels(date.startOfToday()), [2027, 1, 1]);
    session.user.prefs.timeZone = "America/Los_Angeles";
    assert.deepEqual(wheels(date.startOfToday()), [2026, 12, 31]);
  }
  finally { mock.timers.reset(); }
});

test("a trip expense's default, noon on the last trip day in the account zone, opens on that day", () => {
  const { instantInZone } = require("./zone") as typeof import("./zone");
  for (const phone of PHONES) {
    process.env.TZ = phone;
    for (const account of ACCOUNTS) {
      const shown = date.instantToPicker(instantInZone(account, 2026, 10, 5, 12), account);
      assert.deepEqual([...wheels(shown), shown.getHours()], [2026, 10, 5, 12], `${phone} / ${account}`);
    }
  }
});

test("When: an instant is shown and edited on the account's clock (gaps row 58)", () => {
  // 10:15 pm on 31 Dec in Kolkata is 4:45 pm in London and 8:45 am in LA.
  const at = new Date("2026-12-31T16:45:00Z");
  for (const phone of PHONES) {
    process.env.TZ = phone;
    for (const account of ACCOUNTS) {
      const shown = date.instantToPicker(at, account);
      const { zonedParts } = require("./zone") as typeof import("./zone");
      const p = zonedParts(at, account);
      assert.deepEqual([shown.getFullYear(), shown.getMonth() + 1, shown.getDate(), shown.getHours(), shown.getMinutes()], [p.year, p.month, p.day, p.hour, p.minute], `${phone} / ${account}`);
      assert.equal(date.pickerToInstant(shown, account).toISOString(), at.toISOString(), `${phone} / ${account} round trip`);
      // Another day on the wheels keeps the account's time of day.
      const nextDay = new Date(shown.getFullYear(), shown.getMonth(), shown.getDate() + 1, shown.getHours(), shown.getMinutes());
      const moved = date.pickerToInstant(nextDay, account);
      const q = zonedParts(moved, account);
      assert.deepEqual([q.hour, q.minute], [p.hour, p.minute], `${phone} / ${account} next day`);
    }
  }
});
