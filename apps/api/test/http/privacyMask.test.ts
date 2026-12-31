import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { useTestApi, type TestUser } from "../harness";
import { resetClock, setClock, txn } from "./readHelpers";
import { HIGHLIGHT_RULE_IDS, rankHighlightRules, type Snapshot } from "../../src/services/highlightRules";
import { formatAmount } from "../../src/utils/money";
import * as copy from "../../src/utils/notificationCopy";
import { goalPace } from "../../src/services/goalPace";
import { runReminders } from "../../src/jobs/reminderJob";

// Gaps row 286. The phone shows every sentence the server writes (highlights, Review, Health,
// notifications) through MaskedText, which hides each rupee figure the app's own
// lib/maskAmounts.ts finds. Privacy mode is a device setting, so the server can't mask for it;
// what it owes the phone is figures that pattern finds. This runs the app's maskAmounts over
// every family of server sentence and fails on any amount left readable.

// The app's module, loaded as Metro would: "@/" from apps/mobile, transpiled only (the API's
// ts-node would type-check it against the API's paths), with the settings store faked.
const MOBILE = join(__dirname, "../../../mobile");
const FAKES: Record<string, unknown> = { "@/store/settings": { useSettings: { getState: () => ({ privacyMode: true, peeking: false }) } } };
const loaded = new Map<string, Record<string, unknown>>();
const tsFile = (base: string) => [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find(existsSync);
const loadApp = (file: string): Record<string, unknown> => {
    const cached = loaded.get(file);
    if (cached) return cached;
    const exports: Record<string, unknown> = {};
    loaded.set(file, exports);
    const plain = Module.createRequire(file);
    const req = (spec: string): unknown => {
        if (spec in FAKES) return FAKES[spec];
        const local = spec.startsWith("@/") ? tsFile(join(MOBILE, spec.slice(2))) : spec.startsWith(".") ? tsFile(join(dirname(file), spec)) : undefined;
        return local ? loadApp(local) : plain(spec);
    };
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    });
    new Function("exports", "require", "module", "__filename", "__dirname", outputText)(exports, req, { exports }, file, dirname(file));
    return exports;
};
const { maskAmounts } = loadApp(join(MOBILE, "lib/maskAmounts.ts")) as { maskAmounts: (sentence: string) => string };

/** An amount a reader could still make out once the app has masked the sentence.
 *  shortcut: a bare number with no currency marker ("2313 over") can't be told from a count
 *  here or by maskAmounts; if a sentence ever needs one, send it as a token instead. */
const LEAKS = [/₹\s?\d/, /\d[\d,]*(?:\.\d+)?\s?(?:rupees?|lakhs?|crores?|Cr\b)/i, /\b(?:Rs\.?|INR)\s?\d/i];
const leaked = (sentence: string): string | null => {
    const masked = maskAmounts(sentence);
    return LEAKS.some((re) => re.test(masked)) ? masked : null;
};
const assertMasks = (where: string, sentence: string) => {
    const masked = leaked(sentence);
    assert.equal(masked, null, `${where}: "${sentence}" masks to "${masked}"`);
};

// Paise from nothing to past a hundred crore, both signs, with the edges of each digit group.
const AMOUNTS = [0, 1, 9, 99, 100, 101, 999, 1_000, 99_999, 1_00_000, 9_99_999, 10_00_000, 1_00_00_000, 12_34_56_789, 1_00_00_00_000, 99_99_99_99_999];
const SIGNED = [...AMOUNTS, ...AMOUNTS.filter((a) => a > 0).map((a) => -a)];

test("every amount the server can print masks whole, alone or in a sentence", () => {
    for (const paise of SIGNED) {
        for (const [name, fmt] of [["formatAmount", formatAmount], ["noticeMoney", copy.noticeMoney]] as const) {
            const figure = fmt(paise);
            assert.equal(maskAmounts(figure), "₹ ••••", `${name}(${paise}) = "${figure}"`);
            for (const frame of ["Spent X of X.", "(about X)", "X saved this period", "Bills — X, mostly Rent.", "Ravi has owed you X since 2 Nov"]) {
                assertMasks(`${name}(${paise})`, frame.split("X").join(figure));
            }
        }
    }
});

const BASE: Snapshot = {
    monthLabel: "2026-09",
    daysElapsed: 15,
    daysInMonth: 30,
    accounts: [],
    budgets: [],
    prevBudgets: [],
    bills: [],
    goals: [],
    healthFocus: null,
    thisMonth: { income: 0, expense: 0, tripExpense: 0, byCategory: [] },
    months: [],
    categoryAverages: [],
    currentStreak: 0,
    investments: { hasInvestments: false, totalValue: 0, daysSinceRevalued: null, contributionStreakMonths: 0 },
    recurring: { count: 0, signature: "", topTitle: null, topAmount: 0, monthlyTotal: 0 },
};
const NOW = new Date("2026-09-15T06:30:00Z");
const lateGoal = goalPace({ target: 50_00_00_000, saved: 1_23_456, createdAt: new Date("2026-01-01T00:00:00Z"), deadline: new Date("2026-11-01T00:00:00Z") }, NOW, "Asia/Kolkata");

// Each makes one or more rules fire, with figures from small to crores.
const SNAPSHOTS: Partial<Snapshot>[] = [
    { budgets: [{ categoryId: "shop", categoryName: "Shopping", limit: 12_00_000, spent: 9_70_050 }] },
    {
        prevBudgets: [{ categoryId: "food", categoryName: "Food", limit: 5_00_000, spent: 6_00_000 }],
        budgets: [{ categoryId: "food", categoryName: "Food", limit: 5_00_000, spent: 1_00_001 }],
    },
    {
        accounts: [{ accountId: "hdfc", name: "HDFC 2", type: "bank", balance: 3_15_000 }],
        bills: [
            { name: "Electricity", amount: 4_20_099, daysUntilDue: 3, accountId: "hdfc" },
            { name: "Internet", amount: 1_00_000, daysUntilDue: 4, accountId: null },
            { name: "Water", amount: 80_000, daysUntilDue: 5, accountId: null },
        ],
    },
    {
        categoryAverages: [{ categoryId: "groc", name: "Groceries", total: 1_00_000 }, { categoryId: "trav", name: "Travel", total: 1_00_00_00_000 }],
        thisMonth: { income: 0, expense: 0, tripExpense: 0, byCategory: [{ categoryId: "groc", name: "Groceries", total: 1_50_000 }, { categoryId: "trav", name: "Travel", total: 1_00_000 }] },
    },
    {
        months: [
            { label: "2026-07", income: 1_00_00_000, expense: 90_00_000, tripExpense: 0 },
            { label: "2026-08", income: 1_00_00_000, expense: 50_00_000, tripExpense: 1_00_000 },
        ],
    },
    { goals: [{ name: "House", target: 50_00_00_000, saved: 1_23_456, pace: lateGoal }] },
    { healthFocus: { label: "Buffer", hint: `${formatAmount(2_00_00_000)} on hand covers 1.5 months. Three months of your own expenses — about ${formatAmount(4_50_00_000)} — is the usual floor.` } },
    { thisMonth: { income: 0, expense: 8_00_000, tripExpense: 0, byCategory: [{ categoryId: "oth", name: "Others", total: 3_00_000 }] } },
    { currentStreak: 12 },
    { investments: { hasInvestments: true, totalValue: 12_34_56_789_00, daysSinceRevalued: 40, contributionStreakMonths: 7 } },
    { recurring: { count: 1, signature: "a", topTitle: "Netflix", topAmount: 64_900, monthlyTotal: 64_900 } },
    { recurring: { count: 3, signature: "b", topTitle: "Rent", topAmount: 2_50_00_000, monthlyTotal: 2_60_00_000 } },
];

test("every highlight rule has a fixture, and each sentence it writes masks fully", () => {
    const fired = new Set<string>();
    for (const over of SNAPSHOTS) {
        for (const h of rankHighlightRules({ ...BASE, ...over })) {
            fired.add(h.ruleId);
            assertMasks(`${h.ruleId} title`, h.title);
            assertMasks(`${h.ruleId} body`, h.body);
        }
    }
    assert.deepEqual([...HIGHLIGHT_RULE_IDS].filter((id) => !fired.has(id)), [], "a rule with no fixture here: add one above");
});

test("every notification sentence masks fully, and no private body carries an amount", () => {
    const flows = [{ income: 0, expenses: 0 }, { income: 1_00_00_000, expenses: 45_000 }, { income: 999, expenses: 12_34_56_789 }];
    const notices: [string, copy.Notice | null][] = [
        ...flows.map((f): [string, copy.Notice | null] => ["daily", copy.dailyNotice("11 Sep", f, copy.owedLine("Ravi", -1_50_000, "2 Sep"))]),
        ...flows.map((f): [string, copy.Notice | null] => ["weekly", copy.weeklyNotice("2 Nov", "8 Nov", f)]),
        ...flows.map((f): [string, copy.Notice | null] => ["monthly", copy.monthlyNotice("November 2026", f, { name: "Bills & Utilities", total: 33_25_000, mostly: "Rent" })]),
        ...[-3, 0, 2].flatMap((days) => [true, false].map((sip): [string, copy.Notice | null] => ["bill", copy.billNotice({ name: "Rent", amount: 2_50_00_000, sip, days, lead: 3, on: "5 Dec" })])),
        ["goal deadline", copy.goalDeadlineNotice("House", 10, 49_98_76_544)],
        ["goal 50%", copy.goalMilestoneNotice("House", 50, 25_00_00_000, 50_00_00_000)],
        ["goal 100%", copy.goalMilestoneNotice("Bike", 100, 1_00_000, 1_00_000)],
        ["investments", copy.investmentNotice(3)],
        ["recurring", copy.recurringNotice(["Netflix", "Gym"])],
        ["return", copy.returnNotice("Headphones", 2, "Mon, 7 Dec")],
        ["warranty", copy.warrantyNotice("Laptop", 1, "Tue, 8 Dec")],
    ];
    for (const [kind, n] of notices) {
        assert.ok(n, kind);
        assertMasks(`${kind} title`, n.title);
        assertMasks(`${kind} body`, n.body);
        if (n.privateBody) assert.doesNotMatch(n.privateBody, /₹|\d[\d,]*\.\d\d/, `${kind} private body`);
    }
});

// The same check over what the API sends: one account with a few months of history, then every
// sentence-bearing reply walked string by string.
const api = useTestApi();
afterEach(resetClock);
after(resetClock);
let me: TestUser;

const strings = (value: unknown, path = ""): [string, string][] =>
    typeof value === "string" ? [[path, value]]
        : Array.isArray(value) ? value.flatMap((v, i) => strings(v, `${path}[${i}]`))
            : value && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k))
                : [];

before(async () => {
    await api.ready();
    me = await api.user("r2s2-mask");
    setClock("2026-01-02T06:30:00Z");
    assert.equal((await me.send("PATCH", "/users/me", { prefs: { notifications: { dailySummary: true, weeklySummary: true, monthlySummary: true, investmentReminder: true, budgetAlerts: true, goalMilestones: true } } })).status, 200);
    const cats: Record<string, string> = {};
    for (const c of (await me.send("GET", "/categories")).json.data as { _id: string; name: string }[]) cats[c.name] = c._id;
    const bank = await me.account("Bank", { startingBalance: 1_23_45_678_90 });
    const fund = await me.account("Index fund", { type: "investment", startingBalance: 50_00_000 });
    const friend = await me.account("Ravi", { type: "person", startingBalance: 0 });
    const spend = (amount: number, category: string, at: string) => txn(me, "expense", amount, bank, at, { category: cats[category], title: category });
    for (const m of ["01", "02", "03"]) {
        await txn(me, "income", 1_50_00_000, bank, `2026-${m}-05T06:30:00Z`, { title: "Salary" });
        await spend(1_00_000, "Groceries", `2026-${m}-10T06:30:00Z`);
        await spend(64_900, "Movies & Events", `2026-${m}-20T06:30:00Z`);
        await txn(me, "transfer", 1_00_000, bank, `2026-${m}-06T06:30:00Z`, { toAccount: fund });
    }
    await txn(me, "expense", 75_050, friend, "2026-03-22T06:30:00Z", { category: cats.Groceries, title: "Dinner" });
    await txn(me, "positiveAdjustment", 50_000, fund, "2026-03-25T06:30:00Z");
    setClock("2026-04-01T06:30:00Z");
    assert.equal((await me.send("POST", "/budgets", { category: cats.Groceries, month: "2026-04", limit: 3_50_000 })).status, 201);
    assert.equal((await me.send("POST", "/bills", { name: "Rent", amount: 2_50_00_000, dueDate: "2026-04-18T06:30:00Z", recurring: true, frequency: "monthly", account: bank })).status, 201);
    const goal = await me.send("POST", "/goals", { name: "House", target: 50_00_00_000, deadline: "2026-10-15T06:30:00Z" });
    await txn(me, "income", 1_50_00_000, bank, "2026-04-05T06:30:00Z", { title: "Salary" });
    setClock("2026-04-10T06:30:00Z");
    await spend(3_10_000, "Groceries", "2026-04-10T06:30:00Z");
    for (const d of ["12", "13", "14", "15"]) await spend(1_000, "Cafes & Snacks", `2026-04-${d}T06:30:00Z`);
    assert.equal((await me.send("POST", `/goals/${goal.json.data._id}/contribute`, { amount: 25_00_00_000 })).status, 200);
    // Evening passes: a daily digest, the weekly on a Monday, the monthly on the 1st, bill reminders.
    for (const at of ["2026-04-01T13:00:00Z", "2026-04-13T13:00:00Z", "2026-04-15T13:00:00Z", "2026-04-18T13:00:00Z"]) {
        setClock(at);
        await runReminders(new Date(at));
    }
    resetClock();
});

test("every sentence the API sends masks fully: highlights, Review, Health, the dashboard and the bell", async () => {
    setClock("2026-04-16T06:30:00Z");
    const replies: Record<string, unknown> = {};
    for (const path of ["/highlights", "/highlights/history", "/reviews?period=month&offset=-1", "/reviews?period=week&offset=-1", "/dashboard/health", "/dashboard/summary", "/dashboard/insights", "/notifications"]) {
        const r = await me.send("GET", path);
        assert.equal(r.status, 200, `${path}: ${r.text.slice(0, 300)}`);
        replies[path] = r.json.data;
    }
    const all = strings(replies);
    const withFigure = all.filter(([, s]) => s.includes("₹"));
    // Guards the check itself: the fixture must have produced real sentences with amounts.
    assert.ok(withFigure.length >= 10, `only ${withFigure.length} sentences with an amount: ${JSON.stringify(withFigure)}`);
    for (const family of ["/highlights", "/reviews?period=month&offset=-1", "/notifications"]) {
        assert.ok(strings(replies[family]).some(([, s]) => s.includes("₹")), `no sentence with an amount from ${family}`);
    }
    for (const [path, s] of all) assertMasks(path, s);
});
