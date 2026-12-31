import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { GrowthPoint, MonthPoint } from "@save-n-spend/types";
import {
  availableFys, axisTicks, bestWorst, estimatePages, monthLabel, fyLabel, fyOf, fyRange, ledgerCsv, ledgerInPeriod,
  holdingBasis, holdingPageRows, investedStepPath, matchPreset, periodBounds, presetSections, profitOf, sectionKeys, slicePeriod,
} from "./investmentsReportMath";

const months = ["2026-09", "2026-10", "2026-11"];
const pt = (month: string): MonthPoint => ({ month, label: month, value: 1, invested: 1, realised: 0, upd: true, contrib: 0 });

describe("profit so far (gaps row 113)", () => {
  it("is the gain still invested plus what redemptions realised", () => {
    assert.equal(profitOf({ value: 20_000_000, invested: 16_000_000, realised: 1_000_000 }), 5_000_000);
    assert.equal(profitOf({ value: 0, invested: 0, realised: 5_000_000 }), 5_000_000);
  });
  it("reads an older API's point, with no realised figure, as before", () => {
    assert.equal(profitOf({ value: 13_000, invested: 10_000 }), 3_000);
  });
});

describe("a holding page's invested without the hub (gaps row 113)", () => {
  const row = (type: string, amount: number, day: string, account: string, toAccount: string | null = null) =>
    ({ type, amount, account, toAccount, occurredAt: `${day}T10:00:00+05:30` }) as Parameters<typeof holdingBasis>[1][number];
  it("is at average cost, as the API works it out", () => {
    // ₹2,00,000 in, revalued to ₹2,50,000, then ₹50,000 out: a fifth of the cost goes with it.
    const history = [
      row("transfer", 5_000_000, "2026-11-01", "f", "bank"),
      row("positiveAdjustment", 5_000_000, "2026-10-01", "f"),
      row("transfer", 5_000_000, "2026-09-01", "bank", "f"),
      row("expense", 99_900, "2026-10-15", "f"),
    ];
    assert.deepEqual(holdingBasis({ _id: "f", startingBalance: 15_000_000, balance: 20_000_000 }, history), { invested: 16_000_000, realisedGain: 1_000_000 });
  });
  it("is the opening amount plus what went in when nothing was redeemed", () => {
    const history = [row("transfer", 1_000_000, "2026-09-01", "bank", "f"), row("negativeAdjustment", 300_000, "2026-10-01", "f")];
    assert.deepEqual(holdingBasis({ _id: "f", startingBalance: 2_000_000, balance: 2_700_000 }, history), { invested: 3_000_000, realisedGain: 0 });
  });
  it("is 0 once everything is redeemed, with the gain realised", () => {
    const history = [row("positiveAdjustment", 5_000_000, "2026-10-01", "f"), row("transfer", 25_000_000, "2026-11-01", "f", "bank")];
    assert.deepEqual(holdingBasis({ _id: "f", startingBalance: 20_000_000, balance: 0 }, history), { invested: 0, realisedGain: 5_000_000 });
  });
});
const gr = (month: string, growth: number | null, extra: Partial<GrowthPoint> = {}): GrowthPoint =>
  ({ month, label: month, growth, pct: null, upd: true, cover: 1, ...extra });

describe("financial years", () => {
  it("runs April to March", () => {
    assert.deepEqual(fyRange(2026), { from: "2026-04", to: "2027-03" });
    assert.equal(fyLabel(2026), "FY 2026–27");
    assert.equal(fyLabel(2099), "FY 2099–00");
  });
  it("places a month in its year", () => {
    assert.equal(fyOf("2026-04"), 2026);
    assert.equal(fyOf("2027-03"), 2026);
    assert.equal(fyOf("2026-03"), 2025);
  });
  it("lists every year the history touches, newest first", () => {
    assert.deepEqual(availableFys("2026-09", "2026-11"), [2026]);
    assert.deepEqual(availableFys("2025-02", "2026-11"), [2026, 2025, 2024]);
  });
});

describe("periods", () => {
  it("clips to the history", () => {
    assert.deepEqual(periodBounds({ kind: "all" }, months), { from: "2026-09", to: "2026-11" });
    assert.deepEqual(periodBounds({ kind: "6m" }, months), { from: "2026-09", to: "2026-11" });
    assert.deepEqual(periodBounds({ kind: "fy", start: 2026 }, months), { from: "2026-09", to: "2026-11" });
  });
  it("is empty for a year with no history", () => {
    assert.equal(periodBounds({ kind: "fy", start: 2025 }, months), null);
    assert.equal(periodBounds({ kind: "all" }, []), null);
  });
  it("takes the last N months of a longer history", () => {
    const long = Array.from({ length: 14 }, (_, i) => `${2025 + Math.floor((i + 8) / 12)}-${String(((i + 8) % 12) + 1).padStart(2, "0")}`);
    assert.equal(periodBounds({ kind: "6m" }, long)?.from, long[8]);
    assert.equal(periodBounds({ kind: "1y" }, long)?.from, long[2]);
  });
  it("slices points and growth together", () => {
    const s = slicePeriod(months.map(pt), months.map((m) => gr(m, 1)), { kind: "fy", start: 2026 });
    assert.equal(s?.points.length, 3);
    const none = slicePeriod(months.map(pt), months.map((m) => gr(m, 1)), { kind: "fy", start: 2024 });
    assert.equal(none, null);
  });
  it("keeps only ledger rows inside the period", () => {
    const l = [{ at: "2026-09-26T00:00:00Z" }, { at: "2026-11-02T00:00:00Z" }] as never[];
    assert.equal(ledgerInPeriod(l, { from: "2026-10", to: "2026-11" }, (iso) => iso.slice(0, 7)).length, 1);
  });
});

describe("sections and presets", () => {
  it("offers portfolio-only sections only for the whole portfolio", () => {
    assert.ok(sectionKeys("all").includes("allocation"));
    assert.ok(!sectionKeys("holding").includes("allocation"));
    assert.ok(sectionKeys("holding").includes("monthTable"));
  });
  it("recognises a preset, and calls anything else custom", () => {
    assert.equal(matchPreset(presetSections("full", "all"), "all"), "full");
    assert.equal(matchPreset(presetSections("summary", "holding"), "holding"), "summary");
    assert.equal(matchPreset(["ledger"], "all"), "ledger");
    assert.equal(matchPreset(["ledger", "summary"], "all"), null);
    assert.equal(matchPreset([], "all"), null);
  });
  it("estimates pages from what is switched on", () => {
    assert.equal(estimatePages(sectionKeys("all"), [6, 6, 6, 6], 6), 1 + 1 + 4 + 1);
    assert.equal(estimatePages(["ledger"], [6, 6, 6, 6], 60), 3);
    assert.equal(estimatePages(["summary"], [6, 6, 6, 6], 0), 1);
  });
  it("gives a holding with a long history more than one page (gaps row 282)", () => {
    // Three years of months and a few updates: the month table alone fills more than a page.
    assert.equal(estimatePages(["holdingPages"], [6, 41], 0), 1 + 2);
    assert.equal(estimatePages(["holdingPages"], [16], 0), 1);
    assert.equal(estimatePages(["holdingPages"], [17], 0), 2);
  });
  it("draws invested level through a month and straight up at a deposit (gaps row 245)", () => {
    const d = investedStepPath([100, 100, 300], (k) => k * 10, (v) => 400 - v);
    assert.equal(d, "M 0.0,300.0 H 10.0 V 300.0 H 20.0 V 100.0");
    assert.ok(!/L /.test(d));
  });
  it("counts a holding page's month and update rows inside the period", () => {
    const points = ["2026-08", ...months].map(pt);
    const growth = points.map((p) => ({ month: p.month, label: p.label, growth: 0, opening: false }) as unknown as GrowthPoint);
    const updates = [{ at: "2026-11-02", change: 1, value: 1 }, { at: "2026-08-03", change: 1, value: 1 }] as unknown as Parameters<typeof holdingPageRows>[0]["updates"];
    const monthOf = (iso: string) => iso.slice(0, 7);
    assert.equal(holdingPageRows({ points, growth, updates }, { kind: "all" }, monthOf), 4 + 2);
    assert.equal(holdingPageRows({ points, growth, updates }, { kind: "fy", start: 2030 }, monthOf), 0);
  });
});

describe("ledger CSV and best/worst", () => {
  it("writes a header, a BOM and escaped cells", () => {
    const csv = ledgerCsv([{ at: "2026-10-12T00:00:00Z", holdingId: "a", holdingName: 'ICICI, "Pru"', kind: "in", amount: 500000, valueAfter: 6854381 }], (iso) => iso.slice(0, 10));
    const lines = csv.slice(1).split("\r\n");
    assert.equal(csv[0], "﻿");
    assert.equal(lines[0], "Date,Holding,Entry,Amount (INR),Value after (INR)");
    assert.equal(lines[1], '2026-10-12,"ICICI, ""Pru""",Money in,5000.00,68543.81');
  });
  it("ignores the opening month and months with no update", () => {
    const g = [gr("a", null, { opening: true }), gr("b", -1267309), gr("c", 0, { upd: false }), gr("d", 3378648)];
    const r = bestWorst(g);
    assert.equal(r.best?.month, "d");
    assert.equal(r.worst?.month, "b");
    assert.deepEqual(bestWorst([gr("a", null, { opening: true })]), { best: null, worst: null });
  });
});

describe("PDF month axis and best month (gaps rows 324, 328)", () => {
  const span = (from: number, count: number) => Array.from({ length: count }, (_, i) => {
    const y = 2022 + Math.floor((from + i - 1) / 12);
    const m = ((from + i - 1) % 12) + 1;
    const month = `${y}-${String(m).padStart(2, "0")}`;
    const short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
    return { month, label: i === 0 || m === 1 ? `${short} ’${String(y).slice(2)}` : short };
  });

  it("anchors the first label at the left edge and the last at the right, with nothing after the spread", () => {
    const ticks = axisTicks(span(3, 46));
    assert.deepEqual(ticks.map((t) => t.k), [0, 15, 30, 45]);
    assert.deepEqual(ticks.map((t) => t.anchor), ["start", "middle", "middle", "end"]);
  });

  it("gives every label its year past twelve months, and leaves a year's labels as the server wrote them", () => {
    assert.deepEqual(axisTicks(span(3, 46)).map((t) => t.text), ["Mar ’22", "Jun ’23", "Sep ’24", "Dec ’25"]);
    assert.deepEqual(axisTicks(span(1, 5)).map((t) => t.text), ["Jan ’22", "Feb", "Mar", "Apr", "May"]);
  });

  it("names an All time best month with its year", () => {
    assert.equal(monthLabel({ month: "2024-02", label: "Feb" }, 30), "Feb ’24");
    assert.equal(monthLabel({ month: "2026-02", label: "Feb" }, 12), "Feb");
  });
});
