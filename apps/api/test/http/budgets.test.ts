import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { useTestApi, type TestUser } from "../harness";
import { failed, resetClock, setClock } from "./readHelpers";
import { migrateBudgetIndex } from "../../src/services/budgetIndex";
import { BUDGET_INDEX_NAME, LEGACY_BUDGET_INDEX_NAME } from "../../src/models/Budget";

// Repeating budgets (2.9.0 decision 4 a): resolution for past, current and future months,
// "this month only" overrides, changes from a month on, stopping, what the 2.8.8/2.8.9 apps'
// requests (no scope) now do, alerts, backup, and the index migration.

const api = useTestApi();
afterEach(() => resetClock());

// 2 Dec 2026 12:00 IST.
const DEC = "2026-12-02T06:30:00.000Z";

type Item = { budget: { _id: string; category: string; month: string; limit: number; repeat?: boolean; endMonth?: string | null; updatedAt: string }; spent: number; kind?: string; usualLimit?: number };
const list = async (u: TestUser, month?: string): Promise<Item[]> => {
    const r = await u.send("GET", `/budgets${month ? `?month=${month}` : ""}`);
    assert.equal(r.status, 200, r.text);
    return r.json.data;
};
const limits = async (u: TestUser, month: string) =>
    (await list(u, month)).map((i) => [i.budget.limit, i.kind, i.usualLimit ?? null]);
const newCategory = async (u: TestUser, name: string) => {
    const r = await u.send("POST", "/categories", { name: `Budgeted ${name}`, kind: "expense" });
    assert.equal(r.status, 201, r.text);
    return r.json.data._id as string;
};
const create = async (u: TestUser, body: Record<string, unknown>) => {
    const r = await u.send("POST", "/budgets", body);
    assert.equal(r.status, 201, r.text);
    return r.json.data as Item["budget"];
};
const rows = (u: TestUser, category: string) =>
    api.ro.col("budgets").find<{ _id: ObjectId; month: string; limit: number; repeat: boolean; endMonth: string | null }>({ userId: new ObjectId(u.id), category: new ObjectId(category) })
        .then((rs) => rs.map((x) => [x.month, x.limit, x.repeat, x.endMonth]).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || Number(a[2]) - Number(b[2])));

let me: TestUser;
before(async () => {
    await api.ready();
    setClock(DEC);
    me = await api.user("budgets");
    resetClock();
});

test("without repeat a budget is for one month, as before 2.9.0", async () => {
    setClock(DEC);
    const cat = await newCategory(me, "One month");
    const b = await create(me, { category: cat, month: "2026-12", limit: 500_000 });
    assert.equal(b.repeat, false);
    assert.equal(b.endMonth, null);
    assert.deepEqual(await limits(me, "2026-12"), [[500_000, "month", null]]);
    assert.deepEqual(await limits(me, "2027-01"), []);
    assert.deepEqual(await limits(me, "2026-11"), []);
    // Another one for the same category and month is still refused.
    failed(await me.send("POST", "/budgets", { category: cat, month: "2026-12", limit: 1 }), 409, "duplicate");
});

test("a repeating budget covers its month and every later one; earlier months keep nothing", async () => {
    setClock(DEC);
    const u = await api.user("repeat");
    const cat = await newCategory(u, "Food");
    const b = await create(u, { category: cat, month: "2026-11", limit: 1_000_000, repeat: true });
    assert.equal(b.repeat, true);
    assert.deepEqual(await limits(u, "2026-10"), []);
    for (const m of ["2026-11", "2026-12", "2027-01", "2028-06"]) assert.deepEqual(await limits(u, m), [[1_000_000, "repeating", null]], m);
    // No month: this month in the user's zone.
    assert.deepEqual((await list(u)).map((i) => i.budget._id), [b._id]);
    // Covered months refuse a second budget, one-month or repeating; an earlier month doesn't.
    failed(await u.send("POST", "/budgets", { category: cat, month: "2027-03", limit: 1 }), 409, "duplicate");
    failed(await u.send("POST", "/budgets", { category: cat, month: "2026-12", limit: 1, repeat: true }), 409, "duplicate");
    assert.equal((await u.send("POST", "/budgets", { category: cat, month: "2026-10", limit: 700_000 })).status, 201);
    assert.deepEqual(await limits(u, "2026-10"), [[700_000, "month", null]]);
});

test("'December only' writes an override; November and January keep the usual limit", async () => {
    setClock(DEC);
    const u = await api.user("override");
    const cat = await newCategory(u, "Shopping");
    const b = await create(u, { category: cat, month: "2026-11", limit: 1_000_000, repeat: true });
    const r = await u.send("PATCH", `/budgets/${b._id}`, { limit: 1_500_000, scope: "month", month: "2026-12" });
    assert.equal(r.status, 200, r.text);
    assert.notEqual(r.json.data._id, b._id);
    assert.equal(r.json.data.repeat, false);
    assert.deepEqual(await limits(u, "2026-11"), [[1_000_000, "repeating", null]]);
    assert.deepEqual(await limits(u, "2026-12"), [[1_500_000, "override", 1_000_000]]);
    assert.deepEqual(await limits(u, "2027-01"), [[1_000_000, "repeating", null]]);
    // Again on the override: it changes, nothing else does.
    assert.equal((await u.send("PATCH", `/budgets/${r.json.data._id}`, { limit: 1_200_000, scope: "month", month: "2026-12" })).status, 200);
    assert.deepEqual(await rows(u, cat), [["2026-11", 1_000_000, true, null], ["2026-12", 1_200_000, false, null]]);
    // Removing the override brings back the usual limit.
    assert.equal((await u.send("DELETE", `/budgets/${r.json.data._id}`)).status, 200);
    assert.deepEqual(await limits(u, "2026-12"), [[1_000_000, "repeating", null]]);
    // An override in the repeating budget's own start month (the 2.9.0 index allows both rows).
    assert.equal((await u.send("PATCH", `/budgets/${b._id}`, { limit: 900_000, scope: "month", month: "2026-11" })).status, 200);
    assert.deepEqual(await limits(u, "2026-11"), [[900_000, "override", 1_000_000]]);
});

test("'from January on' ends the old limit in December; the onward part keeps the id; past months never change", async () => {
    setClock(DEC);
    const u = await api.user("onward");
    const cat = await newCategory(u, "Fuel");
    const b = await create(u, { category: cat, month: "2026-10", limit: 400_000, repeat: true });
    const r = await u.send("PATCH", `/budgets/${b._id}`, { limit: 600_000, scope: "onward", month: "2027-01" });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data._id, b._id);
    assert.equal(r.json.data.month, "2027-01");
    assert.deepEqual(await rows(u, cat), [["2026-10", 400_000, true, "2026-12"], ["2027-01", 600_000, true, null]]);
    for (const m of ["2026-10", "2026-11", "2026-12"]) assert.deepEqual(await limits(u, m), [[400_000, "repeating", null]], m);
    assert.deepEqual(await limits(u, "2027-01"), [[600_000, "repeating", null]]);
    assert.deepEqual(await limits(u, "2027-07"), [[600_000, "repeating", null]]);
    // In its own start month: changed in place, no new row.
    assert.equal((await u.send("PATCH", `/budgets/${b._id}`, { limit: 650_000, scope: "onward", month: "2027-01" })).status, 200);
    assert.equal((await rows(u, cat)).length, 2);
    // "Onward" from a month with an override drops the override.
    const o = await u.send("PATCH", `/budgets/${b._id}`, { limit: 1, scope: "month", month: "2027-03" });
    assert.equal((await u.send("PATCH", `/budgets/${o.json.data._id}`, { limit: 700_000, scope: "onward", month: "2027-03" })).status, 200);
    assert.deepEqual(await rows(u, cat), [["2026-10", 400_000, true, "2026-12"], ["2027-01", 650_000, true, "2027-02"], ["2027-03", 700_000, true, null]]);
    // A one-month budget made to repeat from its month keeps its id.
    const cat2 = await newCategory(u, "Gym");
    const one = await create(u, { category: cat2, month: "2026-12", limit: 300_000 });
    const made = await u.send("PATCH", `/budgets/${one._id}`, { limit: 300_000, scope: "onward", month: "2026-12" });
    assert.equal(made.json.data._id, one._id);
    assert.deepEqual(await rows(u, cat2), [["2026-12", 300_000, true, null]]);
});

test("stopping from a month: earlier months keep theirs, nothing from that month on", async () => {
    setClock(DEC);
    const u = await api.user("stop");
    const cat = await newCategory(u, "Food & Dining");
    const b = await create(u, { category: cat, month: "2026-10", limit: 1_000_000, repeat: true });
    const o = await u.send("PATCH", `/budgets/${b._id}`, { limit: 5, scope: "month", month: "2027-02" });
    assert.equal(o.status, 200);
    const r = await u.send("DELETE", `/budgets/${b._id}?scope=onward&month=2026-12`);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(await rows(u, cat), [["2026-10", 1_000_000, true, "2026-11"]]);
    assert.deepEqual(await limits(u, "2026-11"), [[1_000_000, "repeating", null]]);
    assert.deepEqual(await limits(u, "2026-12"), []);
    assert.deepEqual(await limits(u, "2027-02"), []);
    // From its own start month: the row goes.
    const cat2 = await newCategory(u, "Shopping");
    const c = await create(u, { category: cat2, month: "2026-12", limit: 1, repeat: true });
    assert.equal((await u.send("DELETE", `/budgets/${c._id}?scope=onward&month=2026-12`)).status, 200);
    assert.deepEqual(await rows(u, cat2), []);
    // Stopping, then starting again later.
    assert.equal((await u.send("POST", "/budgets", { category: cat, month: "2027-01", limit: 2_000_000, repeat: true })).status, 201);
    assert.deepEqual(await limits(u, "2026-12"), []);
    assert.deepEqual(await limits(u, "2027-01"), [[2_000_000, "repeating", null]]);
});

test("the 2.8.8/2.8.9 apps' requests: a PATCH without scope changes a repeating budget from this month on, and their Undo lands", async () => {
    setClock(DEC);
    const u = await api.user("old-app");
    const cat = await newCategory(u, "Groceries");
    const b = await create(u, { category: cat, month: "2026-10", limit: 1_000_000, repeat: true });
    const saved = await u.send("PATCH", `/budgets/${b._id}`, { limit: 1_200_000 });
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.json.data._id, b._id);
    assert.deepEqual(await rows(u, cat), [["2026-10", 1_000_000, true, "2026-11"], ["2026-12", 1_200_000, true, null]]);
    // Undo: the previous limit with If-Match, to the same id. A minute later, so the undo's own
    // write has a later updatedAt than the save's.
    setClock("2026-12-02T06:31:00.000Z");
    const undo = await u.send("PATCH", `/budgets/${b._id}`, { limit: 1_000_000 }, { headers: { "If-Match": saved.json.data.updatedAt } });
    assert.equal(undo.status, 200, undo.text);
    assert.deepEqual(await limits(u, "2026-12"), [[1_000_000, "repeating", null]]);
    failed(await u.send("PATCH", `/budgets/${b._id}`, { limit: 1 }, { headers: { "If-Match": saved.json.data.updatedAt } }), 409, "conflict");
    // A one-month budget changes in place.
    const cat2 = await newCategory(u, "Cabs");
    const one = await create(u, { category: cat2, month: "2026-12", limit: 100 });
    assert.equal((await u.send("PATCH", `/budgets/${one._id}`, { limit: 200 })).json.data.limit, 200);
    assert.deepEqual(await rows(u, cat2), [["2026-12", 200, false, null]]);
    // A segment that ended changes in place (it only covers its own months).
    const ended = (await api.ro.col("budgets").find<{ _id: ObjectId }>({ category: new ObjectId(cat), endMonth: "2026-11" }))[0];
    assert.equal((await u.send("PATCH", `/budgets/${ended._id}`, { limit: 900_000 })).status, 200);
    assert.deepEqual(await rows(u, cat), [["2026-10", 900_000, true, "2026-11"], ["2026-12", 1_000_000, true, null]]);
});

test("the 2.8.8/2.8.9 apps' DELETE: a repeating budget stops from this month; one starting this month, or a one-month one, goes", async () => {
    setClock(DEC);
    const u = await api.user("old-delete");
    const cat = await newCategory(u, "Food");
    const b = await create(u, { category: cat, month: "2026-10", limit: 1_000_000, repeat: true });
    assert.equal((await u.send("DELETE", `/budgets/${b._id}`)).status, 200);
    assert.deepEqual(await rows(u, cat), [["2026-10", 1_000_000, true, "2026-11"]]);
    assert.deepEqual(await limits(u, "2026-12"), []);
    const cat2 = await newCategory(u, "Shop");
    const c = await create(u, { category: cat2, month: "2026-12", limit: 1, repeat: true });
    assert.equal((await u.send("DELETE", `/budgets/${c._id}`)).status, 200);
    assert.deepEqual(await rows(u, cat2), []);
    const one = await create(u, { category: cat2, month: "2026-12", limit: 1 });
    assert.equal((await u.send("DELETE", `/budgets/${one._id}`)).status, 200);
    assert.deepEqual(await rows(u, cat2), []);
});

test("'this month' is the user's own: at 00:14 on 1 Dec in IST it's December, in Los Angeles still November", async () => {
    // 30 Nov 2026 18:44 UTC = 1 Dec 00:14 IST = 30 Nov 10:44 in Los Angeles.
    const AT = "2026-11-30T18:44:00.000Z";
    setClock(AT);
    for (const [zone, month] of [["Asia/Kolkata", "2026-12"], ["America/Los_Angeles", "2026-11"]] as const) {
        const u = await api.user(`zone-${month}`);
        assert.equal((await u.send("PATCH", "/users/me", { prefs: { timeZone: zone } })).status, 200);
        const cat = await newCategory(u, "Food");
        const b = await create(u, { category: cat, month: "2026-09", limit: 100, repeat: true });
        assert.equal((await u.send("PATCH", `/budgets/${b._id}`, { limit: 200 })).status, 200);
        assert.deepEqual((await rows(u, cat)).map((r) => r[0]), ["2026-09", month], zone);
        assert.deepEqual((await list(u)).map((i) => i.budget.limit), [200], zone);
    }
});

test("validation: scope and month together, DELETE stops only onward, and someone else's budget is not found", async () => {
    setClock(DEC);
    const u = await api.user("validate");
    const cat = await newCategory(u, "Misc");
    const b = await create(u, { category: cat, month: "2026-12", limit: 100, repeat: true });
    failed(await u.send("PATCH", `/budgets/${b._id}`, { limit: 1, scope: "month" }), 400, "invalid_input");
    failed(await u.send("PATCH", `/budgets/${b._id}`, { limit: 1, month: "2026-12" }), 400, "invalid_input");
    failed(await u.send("PATCH", `/budgets/${b._id}`, { limit: 1, scope: "later", month: "2026-12" }), 400, "invalid_input");
    failed(await u.send("PATCH", `/budgets/${b._id}`, { limit: 1, scope: "month", month: "2026-13" }), 400, "invalid_input");
    failed(await u.send("POST", "/budgets", { category: cat, month: "2027-01", limit: 1, repeat: "yes" }), 400, "invalid_input");
    failed(await u.send("DELETE", `/budgets/${b._id}?scope=month&month=2026-12`), 400, "invalid_input");
    failed(await u.send("DELETE", `/budgets/${b._id}?scope=onward`), 400, "invalid_input");
    failed(await me.send("PATCH", `/budgets/${b._id}`, { limit: 1, scope: "onward", month: "2026-12" }), 404, "not_found");
    failed(await me.send("DELETE", `/budgets/${b._id}?scope=onward&month=2026-12`), 404, "not_found");
    assert.deepEqual(await rows(u, cat), [["2026-12", 100, true, null]]);
});

test("a repeating budget raises alerts in a later month, once per month", async () => {
    setClock(DEC);
    const u = await api.user("alerts");
    const bank = await u.account("Bank");
    const cat = await newCategory(u, "Dining");
    const b = await create(u, { category: cat, month: "2026-11", limit: 100_000, repeat: true });
    const spend = (amount: number) => u.send("POST", "/transactions", { type: "expense", amount, account: bank, category: cat, title: "Dinner", occurredAt: DEC });
    assert.equal((await spend(85_000)).status, 201);
    const notes = await api.ro.col("notifications").find<{ dedupeKey: string }>({ userId: new ObjectId(u.id) });
    assert.deepEqual(notes.map((n) => n.dedupeKey), [`budget:${b._id}:2026-12:warn`]);
    assert.deepEqual((await list(u, "2026-12")).map((i) => i.spent), [85_000]);
});

test("backup carries repeat and endMonth; a backup without them restores one-month budgets", async () => {
    setClock(DEC);
    const u = await api.user("backup");
    const cat = await newCategory(u, "Travel");
    const b = await create(u, { category: cat, month: "2026-10", limit: 100, repeat: true });
    assert.equal((await u.send("PATCH", `/budgets/${b._id}`, { limit: 200, scope: "onward", month: "2026-12" })).status, 200);
    const backup = (await u.send("GET", "/backup")).json.data;
    assert.deepEqual(backup.budgets.map((x: Item["budget"]) => [x.month, x.repeat, x.endMonth]).sort(), [["2026-10", true, "2026-11"], ["2026-12", true, null]]);
    const restored = await u.send("POST", "/backup/restore", { ...backup, confirm: true });
    assert.equal(restored.status, 200, restored.text);
    assert.deepEqual(await rows(u, cat), [["2026-10", 100, true, "2026-11"], ["2026-12", 200, true, null]]);

    // As a 2.8.9 backup would have it.
    const old = { ...backup, budgets: [{ _id: b._id, userId: u.id, category: cat, month: "2026-11", limit: 300 }] };
    api.resetLimits();
    assert.equal((await u.send("POST", "/backup/restore", { ...old, confirm: true })).status, 200);
    assert.deepEqual(await rows(u, cat), [["2026-11", 300, false, null]]);
    assert.deepEqual(await limits(u, "2026-12"), []);
});

test("index migration: rows from before 2.9.0 get repeat false, the new index is built before the old one goes, and a second run does nothing", async () => {
    // `me` was signed in under 2 Dec; its token lapses a week later on the real clock.
    setClock(DEC);
    const budgets = api.db().collection("budgets");
    // The 2.8.9 index, and a row as 2.8.9 saved it (no repeat, no endMonth). The earlier tests'
    // rows go first: some share a month, which the old index refuses.
    await budgets.deleteMany({});
    await budgets.createIndex({ userId: 1, category: 1, month: 1 }, { unique: true, name: LEGACY_BUDGET_INDEX_NAME });
    const uid = new ObjectId(me.id);
    const cat = new ObjectId(await newCategory(me, "Legacy"));
    await budgets.insertOne({ userId: uid, category: cat, month: "2026-11", limit: 100, createdAt: new Date(), updatedAt: new Date() });

    const first = await migrateBudgetIndex();
    assert.equal(first.dropped, true);
    assert.ok(first.backfilled >= 1);
    const names = (await budgets.indexes()).map((ix) => ix.name);
    assert.ok(names.includes(BUDGET_INDEX_NAME));
    assert.ok(!names.includes(LEGACY_BUDGET_INDEX_NAME));
    const legacy = await budgets.findOne({ category: cat });
    assert.equal(legacy?.repeat, false);
    assert.equal(legacy?.endMonth, null);
    assert.deepEqual(await migrateBudgetIndex(), { backfilled: 0, built: false, dropped: false });

    // Now a repeating budget and an override share a start month.
    setClock(DEC);
    const r = await me.send("PATCH", `/budgets/${legacy!._id}`, { limit: 100, scope: "onward", month: "2026-11" });
    assert.equal(r.status, 200, r.text);
    assert.equal((await me.send("PATCH", `/budgets/${legacy!._id}`, { limit: 50, scope: "month", month: "2026-11" })).status, 200);
    assert.deepEqual(await rows(me, String(cat)), [["2026-11", 50, false, null], ["2026-11", 100, true, null]]);
    // And the new index still refuses a true duplicate.
    await assert.rejects(budgets.insertOne({ userId: uid, category: cat, month: "2026-11", limit: 1, repeat: true }), /E11000/);
});

test("a budget on an income category is refused (SNS-144)", async () => {
    const u = await api.user("budgets-income");
    const income = await u.category("income");
    failed(await u.send("POST", "/budgets", { category: income, month: "2026-12", limit: 10_000 }), 400, "invalid_reference");
});

test("archiving a category drops its budget from this month on and keeps past months (SNS-143)", async () => {
    setClock(DEC);
    const u = await api.user("budgets-archived");
    const cat = await newCategory(u, "Archived");
    await create(u, { category: cat, month: "2026-11", limit: 500_000, repeat: true });
    assert.equal((await u.send("DELETE", `/categories/${cat}`)).status, 200);
    assert.deepEqual([(await list(u)).length, (await list(u, "2027-01")).length], [0, 0]);
    assert.deepEqual(await limits(u, "2026-11"), [[500_000, "repeating", null]]);
});

test("a budget's spent counts an entry dated later this month only from its own day (SNS-63)", async () => {
    resetClock();
    // Signed up on the real clock, so its token outlives the frozen dates below.
    const u = await api.user("budgets-future");
    setClock(DEC);
    const cat = await newCategory(u, "Future");
    const bank = await u.account("Bank", { startingBalance: 1_000_000 });
    await create(u, { category: cat, month: "2026-12", limit: 500_000 });
    for (const [amount, occurredAt] of [[1_000, "2026-12-01T06:30:00Z"], [7_000, "2026-12-20T06:30:00Z"]] as const) {
        assert.equal((await u.send("POST", "/transactions", { type: "expense", amount, account: bank, category: cat, title: "Spend", occurredAt })).status, 201);
    }
    assert.deepEqual((await list(u)).map((i) => i.spent), [1_000]);
    setClock("2026-12-20T06:30:00Z");
    assert.deepEqual((await list(u, "2026-12")).map((i) => i.spent), [8_000]);
});
