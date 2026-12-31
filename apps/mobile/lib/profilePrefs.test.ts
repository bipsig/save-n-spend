import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "zustand/vanilla";
import { fake, relaunch } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/profilePrefs.test.ts
//
// Gaps row 109: a server-backed switch flips at once, not when a waking server answers, and is
// put back when the save fails.

type User = { _id: string; prefs: { timeZone: string; notifications: Record<string, boolean | number> } };

const launch = () => {
  const session = createStore<{ user: User | null; setUser: (u: User) => void }>((set) => ({
    user: { _id: "u1", prefs: { timeZone: "Asia/Kolkata", notifications: { dailySummary: false, weeklySummary: false } } },
    setUser: (user) => set({ user }),
  }));
  let reply: () => Promise<unknown> = async () => null;
  fake("@/store/session", { useSession: session });
  fake("@/store/pendingDeletes", { usePendingDeletes: { getState: () => ({ flushAll: async () => {} }) } });
  fake("@/lib/push", { detachPush: async () => {} });
  fake("@/lib/perUser", { clearPerUser: async () => {} });
  fake("@/lib/zone", { deviceZone: () => "Asia/Kolkata" });
  fake("@/lib/api", { del: async () => null, post: async () => null, patch: () => reply() });
  relaunch();
  const profile = require("./profile") as typeof import("./profile");
  return { profile, session, answer: (r: () => Promise<unknown>) => { reply = r; } };
};

const daily = (app: ReturnType<typeof launch>) => app.session.getState().user?.prefs.notifications.dailySummary;

test("the switch is on before the server answers, and stays on when it says yes", async () => {
  const app = launch();
  let finish: (u: unknown) => void = () => {};
  app.answer(() => new Promise((resolve) => { finish = resolve; }));
  const saving = app.profile.updatePrefs({ notifications: { dailySummary: true } });
  assert.equal(daily(app), true);
  assert.equal(app.session.getState().user?.prefs.notifications.weeklySummary, false);
  finish({ _id: "u1", prefs: { timeZone: "Asia/Kolkata", notifications: { dailySummary: true, weeklySummary: false } } });
  await saving;
  assert.equal(daily(app), true);
});

test("a refused save puts back only what it changed", async () => {
  const app = launch();
  let fail: (e: Error) => void = () => {};
  app.answer(() => new Promise((_r, reject) => { fail = reject; }));
  const saving = app.profile.updatePrefs({ notifications: { dailySummary: true } });
  // Another switch flipped while the first save is out.
  const user = app.session.getState().user!;
  app.session.getState().setUser({ ...user, prefs: { ...user.prefs, notifications: { ...user.prefs.notifications, weeklySummary: true } } });
  fail(new Error("You're offline"));
  await assert.rejects(saving);
  assert.equal(daily(app), false);
  assert.equal(app.session.getState().user?.prefs.notifications.weeklySummary, true);
});
