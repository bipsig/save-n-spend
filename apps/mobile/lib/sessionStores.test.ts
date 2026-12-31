import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/node";

// Run from apps/api: TS_NODE_TRANSPILE_ONLY=true node --require ts-node/register --test ../mobile/lib/sessionStores.test.ts
//
// Gaps row 183: a store load still on its way when the session ends never writes the previous
// user's data back, and the trip names load again for the next user.

type Pending = { path: string; resolve: (data: unknown) => void };
const pending: Pending[] = [];
const ask = (path: string) => new Promise<unknown>((resolve) => pending.push({ path, resolve }));
const answer = (path: string, data: unknown) => {
  const i = pending.findIndex((p) => p.path === path);
  assert.notEqual(i, -1, `nothing asked for ${path}`);
  pending.splice(i, 1)[0].resolve(data);
};
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

fake("@/lib/secure", { getToken: async () => null, getRefreshToken: async () => null, setToken: async () => {}, setRefreshToken: async () => {}, clearToken: async () => {}, clearRefreshToken: async () => {} });
const feedbackCleared: string[] = [];
fake("@/store/feedback", { clearFeedbackFor: async (id: string) => { feedbackCleared.push(id); } });
let cleared = 0;
fake("@/lib/offlineCache", { clearAll: async () => { cleared++; } });
fake("@/lib/api", {
  get: (path: string) => ask(path),
  getFetched: async (path: string) => ({ data: await ask(path), fetchedAt: 1, fromCache: false }),
});

const { useSession } = require("../store/session") as typeof import("../store/session");
const { useAccountStore } = require("../store/accounts") as typeof import("../store/accounts");
const { useTripNameStore } = require("../store/tripNames") as typeof import("../store/tripNames");
const { useTitleSuggestionStore } = require("../store/titleSuggestions") as typeof import("../store/titleSuggestions");

const user = (id: string) => ({ _id: id, name: id, email: `${id}@example.com` }) as never;

test("an accounts load that lands after sign-out leaves the store empty", async () => {
  useSession.getState().setUser(user("u1"));
  const load = useAccountStore.getState().load();
  await useSession.getState().signOut();
  useAccountStore.getState().reset();
  answer("/accounts", [{ _id: "a1", name: "Old user's bank" }]);
  await load;
  assert.deepEqual(useAccountStore.getState().list, []);
  assert.equal(useAccountStore.getState().loaded, false);
});

test("a title-suggestions load from the previous account is dropped when the next signs in", async () => {
  useSession.getState().setUser(user("u1"));
  const load = useTitleSuggestionStore.getState().load();
  useSession.getState().setUser(user("u2"));
  answer("/transactions/title-suggestions", [{ title: "Old user's rent" }]);
  await load;
  assert.deepEqual(useTitleSuggestionStore.getState().list, []);
});

test("trip names in flight at sign-out are dropped, and the next user's names load", async () => {
  useSession.getState().setUser(user("u1"));
  const old = useTripNameStore.getState().load();
  await useSession.getState().signOut();
  useTripNameStore.getState().reset();
  useSession.getState().setUser(user("u2"));
  const next = useTripNameStore.getState().load();
  assert.equal(pending.filter((p) => p.path === "/trips").length, 2, "the next user asks again, not joining the old load");

  answer("/trips", { trips: [{ _id: "t1", name: "Old user's Goa", emoji: "🏖", startDate: "2026-01-01", endDate: "2026-01-05" }] });
  await old;
  await settle();
  assert.equal(useTripNameStore.getState().loaded, false);

  answer("/trips", { trips: [{ _id: "t2", name: "Manali", emoji: "🏔", startDate: "2026-02-01", endDate: "2026-02-05" }] });
  await next;
  assert.deepEqual(Object.keys(useTripNameStore.getState().byId), ["t2"]);
});

test("a restore clears the saved copies and reloads every store, trip names included", async () => {
  const { reloadSession } = require("./sessionStores") as typeof import("./sessionStores");
  useSession.getState().setUser(user("u3"));
  useTripNameStore.setState({ byId: { t9: { name: "Before restore", emoji: "x", startDate: "", endDate: "" } }, loaded: true });
  useAccountStore.setState({ list: [{ _id: "a9" } as never], loaded: true });
  const before = cleared;
  pending.length = 0;
  const reload = reloadSession();
  await settle();
  assert.equal(cleared, before + 1);
  assert.deepEqual(useTripNameStore.getState(), { ...useTripNameStore.getState(), byId: {}, loaded: false });
  assert.deepEqual(pending.map((p) => p.path).sort(), ["/accounts", "/categories?include=archived", "/notifications?page=1&limit=20", "/transactions/title-suggestions"].sort());
  answer("/accounts", [{ _id: "a10" }]);
  answer("/categories?include=archived", []);
  answer("/notifications?page=1&limit=20", { items: [], unread: 0, page: 1, hasNextPage: false });
  answer("/transactions/title-suggestions", []);
  await reload;
  assert.deepEqual(useAccountStore.getState().list.map((a) => a._id), ["a10"]);
});

// Gaps row 272: a refused refresh signs out through the store, not logOut().
test("every sign-out clears the account's report draft, named by the token before /me answers", async () => {
  feedbackCleared.length = 0;
  useSession.getState().setUser(user("6a76f00dc0ffee0000c688aa"));
  await useSession.getState().signOut();
  const token = `e30.${Buffer.from(JSON.stringify({ userId: "65a1b2c3d4e5f60718293a41" })).toString("base64url")}.sig`;
  useSession.setState({ token, user: null });
  await useSession.getState().signOut();
  assert.deepEqual(feedbackCleared, ["6a76f00dc0ffee0000c688aa", "65a1b2c3d4e5f60718293a41"]);
});
