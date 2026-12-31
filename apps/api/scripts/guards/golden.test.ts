import { test } from "node:test";
import assert from "node:assert/strict";
import { compareSnapshots } from "./golden";

const snap = (responses: Record<string, { status: number; body: unknown }>) => ({ meta: {}, responses });
const ok = (data: unknown, message = "Fetched") => ({ status: 200, body: { success: true, statusCode: 200, message, data } });

test("identical recordings have no differences", () => {
    const a = snap({ "GET /accounts": ok([{ _id: "1", balance: 5 }]) });
    assert.deepEqual(compareSnapshots(a, a), []);
});

test("agreed changes are allowed: internal fields removed, message wording", () => {
    const a = snap({ "GET /accounts": ok([{ _id: "1", balance: 5, userId: "u", __v: 0 }], "Accounts fetched successfully") });
    const b = snap({ "GET /accounts": ok([{ _id: "1", balance: 5 }], "Accounts fetched") });
    const diffs = compareSnapshots(a, b);
    assert.equal(diffs.length, 3);
    assert.ok(diffs.every((d) => d.allowed));
});

test("anything else is a difference: a value, a new field, a status, a missing request", () => {
    const a = snap({ "GET /accounts": ok([{ _id: "1", balance: 5 }]), "GET /goals": ok([]) });
    const b = snap({ "GET /accounts": { status: 500, body: { success: false, data: [{ _id: "1", balance: 6, extra: 1 }] } } });
    const bad = compareSnapshots(a, b).filter((d) => !d.allowed).map((d) => `${d.request} ${d.path}`);
    assert.ok(bad.includes("GET /accounts (status)"));
    assert.ok(bad.includes("GET /accounts data.0.balance"));
    assert.ok(bad.includes("GET /accounts data.0.extra"));
    assert.ok(bad.includes("GET /goals (request)"));
});

test("time-driven values and unordered lists don't count", () => {
    const a = snap({ "GET /investments": ok({ annualReturn: 0.0389384274 }), "GET /transactions/title-suggestions": ok([{ title: "A" }, { title: "B" }]), "GET /investments/report": ok({ asOf: "t1" }) });
    const b = snap({ "GET /investments": ok({ annualReturn: 0.0389384128 }), "GET /transactions/title-suggestions": ok([{ title: "B" }, { title: "A" }]), "GET /investments/report": ok({ asOf: "t2" }) });
    assert.deepEqual(compareSnapshots(a, b), []);
    const moved = snap({ "GET /investments": ok({ annualReturn: 0.05 }), "GET /transactions/title-suggestions": ok([{ title: "A" }, { title: "B" }]), "GET /investments/report": ok({ asOf: "t1" }) });
    assert.equal(compareSnapshots(a, moved).length, 1);
});

test("2.8.4 everyday pass: the new everyday fields and the health buffer's values are allowed, an old field's value is not", () => {
    const before = snap({
        "GET /dashboard/health": ok({ score: 60, runwayMonths: 0.5, pillars: [{ score: 22 }] }),
        "GET /insights?period=month&offset=0": ok({ trend: [{ amount: 5 }], avgDailySpendCurrent: 3 }),
    });
    const after = snap({
        "GET /dashboard/health": ok({ score: 61, runwayMonths: 0.6, pillars: [{ score: 23 }] }),
        "GET /insights?period=month&offset=0": ok({ trend: [{ amount: 6, tripAmount: 1 }], avgDailySpendCurrent: 3, avgDailyEverydaySpendCurrent: 2 }),
    });
    assert.deepEqual(compareSnapshots(before, after).map((d) => [d.path, !!d.allowed]), [
        ["data.score", true], ["data.runwayMonths", true], ["data.pillars.0.score", true],
        ["data.trend.0.amount", false], ["data.trend.0.tripAmount", true], ["data.avgDailyEverydaySpendCurrent", true],
    ]);
});

test("GET /highlights generatedAt is a timestamp; the highlights themselves still count", () => {
    const at = (generatedAt: string, title: string) => snap({ "GET /highlights": ok({ generatedAt, highlights: [{ title }] }) });
    assert.deepEqual(compareSnapshots(at("t1", "A"), at("t2", "A")), []);
    assert.deepEqual(compareSnapshots(at("t1", "A"), at("t2", "B")).map((d) => d.path), ["data.highlights.0.title"]);
});

test("Goal watch's projectedDate moves with the clock; the goal it names still counts", () => {
    const at = (projectedDate: string, goalName: string) => snap({ "GET /dashboard/insights": ok({ forYou: { goalWatch: { goalName, projectedDate } } }) });
    assert.deepEqual(compareSnapshots(at("t1", "Car"), at("t2", "Car")), []);
    assert.deepEqual(compareSnapshots(at("t1", "Car"), at("t2", "Bike")).map((d) => d.path), ["data.forYou.goalWatch.goalName"]);
});

test("R2 page shape: an old page compares to a new one, items to docs and total to totalDocs; ties by _id", () => {
    const row = (id: string, at: string, amount = 1) => ({ _id: id, occurredAt: at, amount });
    const old = { docs: [row("b", "t2"), row("a", "t2"), row("c", "t1")], totalDocs: 3, limit: 20, page: 1, totalPages: 1, pagingCounter: 1, hasPrevPage: false, hasNextPage: false, prevPage: null, nextPage: null };
    const now = { items: [row("a", "t2"), row("b", "t2"), row("c", "t1")], page: 1, limit: 20, hasNextPage: false, total: 3 };
    const diffs = compareSnapshots(snap({ "GET /transactions?page=1&limit=20": ok(old) }), snap({ "GET /transactions?page=1&limit=20": ok(now) }));
    assert.ok(diffs.length > 0 && diffs.every((d) => d.allowed === "page shape (R2)"), JSON.stringify(diffs));
    const wrong = compareSnapshots(snap({ "GET /transactions?page=1&limit=20": ok(old) }), snap({ "GET /transactions?page=1&limit=20": ok({ ...now, total: 4, items: [row("a", "t2", 9), row("b", "t2"), row("c", "t1")] }) }));
    assert.deepEqual(wrong.filter((d) => !d.allowed).map((d) => d.path).sort(), ["data.items.0.amount", "data.total"]);
    const feed = compareSnapshots(snap({ "GET /notifications?page=1&limit=20": ok({ items: [], unread: 0, page: 1, hasNextPage: false }) }),
        snap({ "GET /notifications?page=1&limit=20": ok({ items: [], unread: 0, page: 1, limit: 20, hasNextPage: false, total: 0 }) }));
    assert.ok(feed.length === 2 && feed.every((d) => d.allowed));
});

test("S2: the backup's new goalContributionLogs is allowed, nothing else new is", () => {
    const diffs = compareSnapshots(snap({ "GET /backup": ok({ goals: [] }) }), snap({ "GET /backup": ok({ goals: [], goalContributionLogs: [], extra: 1 }) }));
    assert.deepEqual(diffs.map((d) => [d.path, !!d.allowed]), [["data.goalContributionLogs", true], ["data.extra", false]]);
});

test("2.8.4: the new trip and share fields, D24 history and Q3 sentences are allowed; other changes are not", () => {
    const before = snap({
        "GET /dashboard/summary": ok({ expenses: 5, netWorth: 9, netWorthTrend: [{ label: "Oct", total: 3 }] }),
        "GET /reviews?period=month&offset=-1": ok({ verdict: { headline: "₹8,655 saved this period" }, netWorth: { total: 1 }, categories: [{ pct: 50 }] }),
    });
    const after = snap({
        "GET /dashboard/summary": ok({ expenses: 6, tripExpenses: 1, netWorth: 9, netWorthTrend: [{ label: "Oct", total: 2 }] }),
        "GET /reviews?period=month&offset=-1": ok({ verdict: { headline: "₹8,655.00 saved this period" }, netWorth: { total: 0 }, categories: [{ pct: 50, share: 55.6 }], tripExpenses: 0 }),
    });
    assert.deepEqual(compareSnapshots(before, after).map((d) => [d.path, !!d.allowed]), [
        ["data.expenses", false],
        ["data.netWorthTrend.0.total", true],
        ["data.tripExpenses", true],
        ["data.verdict.headline", true],
        ["data.netWorth.total", true],
        ["data.categories.0.share", true],
        ["data.tripExpenses", true],
    ]);
});

test("2.8.6 row 26: the dashboard's net worth month labels may move; other labels may not", () => {
    const at = (request: string, label: string) => snap({ [request]: ok({ netWorthTrend: [{ label, total: 3 }] }) });
    const allowed = (request: string) => compareSnapshots(at(request, "Nov 2026"), at(request, "Oct 2026")).map((d) => [d.path, !!d.allowed]);
    assert.deepEqual(allowed("GET /dashboard/summary"), [["data.netWorthTrend.0.label", true]]);
    assert.deepEqual(allowed("GET /investments/trend"), [["data.netWorthTrend.0.label", false]]);
});

test("2.8.9: bill and goal days and the review's moment dates are allowed; a bill's due date is not", () => {
    const a = snap({
        "GET /bills": ok([{ _id: "1", dueDate: "2026-12-02T18:30:00.000Z" }]),
        "GET /goals": ok([{ _id: "g" }]),
        "GET /reviews?period=month&offset=-1": ok({ timeline: [{ date: "2026-11-30T18:30:00.000Z", text: "Period closes" }] }),
    });
    const b = snap({
        "GET /bills": ok([{ _id: "1", dueDate: "2026-12-02T18:30:00.000Z", dueDay: "2026-12-03", anchorDay: 3, settled: false }]),
        "GET /goals": ok([{ _id: "g", deadlineDay: "2027-01-10" }]),
        "GET /reviews?period=month&offset=-1": ok({ timeline: [{ date: "2026-11-30T18:29:59.999Z", text: "Period closes" }] }),
    });
    const diffs = compareSnapshots(a, b);
    assert.equal(diffs.length, 5);
    assert.ok(diffs.every((d) => d.allowed?.startsWith("2.8.9")), JSON.stringify(diffs));
    const moved = snap({ "GET /bills": ok([{ _id: "1", dueDate: "2026-12-03T18:30:00.000Z", dueDay: "2026-12-03", anchorDay: 3, settled: false }]) });
    assert.deepEqual(compareSnapshots(snap({ "GET /bills": b.responses["GET /bills"] }), moved).map((d) => [d.path, d.allowed]), [["data.0.dueDate", null]]);
});

test("health hints: the goal-pace and overdue wordings have their own lines, ahead of 2.8.4's", () => {
    const hint = (h: string) => snap({ "GET /dashboard/health": ok({ pillars: [{ hint: h }], focus: { hint: h } }) });
    const reasons = (a: string, b: string) => compareSnapshots(hint(a), hint(b)).map((d) => d.allowed);
    const goal = (rs: string) => `Bike needs about ₹${rs} a month to land by Mar 2027. You have been adding roughly ₹0.00.`;
    assert.deepEqual(reasons(goal("1,53,061.22"), goal("1,55,293.37")), Array(2).fill("2.8.6 row 27: one goal-pace formula, so a goal's monthly need moves"));
    assert.deepEqual(
        reasons("Rent is 3 days overdue. This is the quickest thing on the list to fix.", "Rent is overdue by 3 days. This is the quickest thing on the list to fix."),
        Array(2).fill("2.8.8 row 153: the bills hint says \"is overdue by N days\""),
    );
    assert.deepEqual(reasons("Keeping 12.0% of what comes in.", "Keeping 12.5% of what comes in."), Array(2).fill("2.8.4 Q3 wording; D21 buffer on everyday spending"));
});

test("2.9.0 G1: the migration's repeat and endMonth on budgets and in the backup are allowed; a limit change is not", () => {
    const a = snap({
        "GET /budgets?month=2026-11": ok([{ budget: { _id: "b", limit: 1_000_000 }, spent: 5 }]),
        "GET /backup": ok({ budgets: [{ _id: "b", limit: 1_000_000 }] }),
    });
    const b = snap({
        "GET /budgets?month=2026-11": ok([{ budget: { _id: "b", limit: 1_200_000, repeat: false, endMonth: null }, spent: 5 }]),
        "GET /backup": ok({ budgets: [{ _id: "b", limit: 1_000_000, repeat: false, endMonth: null }] }),
    });
    assert.deepEqual(compareSnapshots(a, b).map((d) => [d.request, d.path, !!d.allowed]), [
        ["GET /budgets?month=2026-11", "data.0.budget.limit", false],
        ["GET /budgets?month=2026-11", "data.0.budget.repeat", true],
        ["GET /budgets?month=2026-11", "data.0.budget.endMonth", true],
        ["GET /backup", "data.budgets.0.repeat", true],
        ["GET /backup", "data.budgets.0.endMonth", true],
    ]);
});
