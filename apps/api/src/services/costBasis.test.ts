import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import path from "path";
import { basisSteps, costBasis, openingFor, type BasisInput } from "./costBasis";
import { holdingTrend } from "./investmentHistoryMath";

const at = (day: string) => new Date(`${day}T10:00:00+05:30`);

// The gaps row 113 case: ₹2,00,000 in, revalued to ₹2,50,000.
const revalued = (more: Partial<BasisInput> = {}): BasisInput => ({
    startingBalance: 20_000_000,
    balance: 25_000_000,
    flows: [],
    updates: [{ at: at("2026-06-01"), amount: 5_000_000 }],
    ...more,
});

describe("costBasis (average cost, gaps row 113)", () => {
    it("a full redemption leaves invested at 0 and the gain realised", () => {
        const h = revalued({ balance: 0, flows: [{ at: at("2026-07-01"), amount: -25_000_000 }] });
        assert.deepEqual(costBasis(h), { invested: 0, realisedGain: 5_000_000 });
    });

    it("a partial redemption takes the same share of the cost as of the value", () => {
        // ₹50,000 of ₹2,50,000 is a fifth: ₹40,000 of cost goes, ₹10,000 is realised.
        const h = revalued({ balance: 20_000_000, flows: [{ at: at("2026-07-01"), amount: -5_000_000 }] });
        assert.deepEqual(costBasis(h), { invested: 16_000_000, realisedGain: 1_000_000 });
        // What's left keeps its gain: ₹2,00,000 worth on ₹1,60,000 invested.
        assert.equal(h.balance - costBasis(h).invested, 4_000_000);
    });

    it("several redemptions, each measured against the value just before it", () => {
        const h = revalued({
            balance: 12_000_000,
            flows: [{ at: at("2026-07-01"), amount: -5_000_000 }, { at: at("2026-09-01"), amount: -6_000_000 }],
            updates: [{ at: at("2026-06-01"), amount: 5_000_000 }, { at: at("2026-08-01"), amount: -2_000_000 }],
        });
        // 1st: 50k of 250k → cost 40k, realised 10k; invested 160k, value 200k.
        // Update −20k → value 180k. 2nd: 60k of 180k (a third) → cost 53,333.33, realised 6,666.67.
        const { steps } = basisSteps(h);
        assert.deepEqual(steps.map((s) => [s.kind, s.value, s.invested, s.realised]), [
            ["update", 25_000_000, 20_000_000, 0],
            ["out", 20_000_000, 16_000_000, 1_000_000],
            ["update", 18_000_000, 16_000_000, 1_000_000],
            ["out", 12_000_000, 10_666_667, 1_666_667],
        ]);
        assert.equal(steps[steps.length - 1].value, h.balance, "the trail ends on today's balance");
    });

    it("a redemption then a top-up: the top-up adds at face value, the realised gain stays", () => {
        const h = revalued({
            balance: 30_000_000,
            flows: [{ at: at("2026-07-01"), amount: -25_000_000 }, { at: at("2026-08-01"), amount: 30_000_000 }],
        });
        assert.deepEqual(costBasis(h), { invested: 30_000_000, realisedGain: 5_000_000 });
    });

    it("a holding worth nothing keeps its cost as a loss until it's redeemed", () => {
        const h: BasisInput = { startingBalance: 10_000_000, balance: 0, flows: [], updates: [{ at: at("2026-06-01"), amount: -10_000_000 }] };
        assert.deepEqual(costBasis(h), { invested: 10_000_000, realisedGain: 0 });
        // Nothing to measure a redemption against: the whole cost goes and the loss is realised.
        const out: BasisInput = { ...h, balance: -100, flows: [{ at: at("2026-07-01"), amount: -100 }] };
        assert.deepEqual(costBasis(out), { invested: 0, realisedGain: 100 - 10_000_000 });
    });

    it("with no redemptions, invested is the opening amount plus what went in", () => {
        const h: BasisInput = { startingBalance: 6_000_000, balance: 7_697_600, flows: [{ at: at("2026-10-12"), amount: 500_000 }, { at: at("2026-11-12"), amount: 500_000 }], updates: [] };
        assert.deepEqual(costBasis(h), { invested: 7_000_000, realisedGain: 0 });
    });

    it("money before an update on the same instant", () => {
        const t = new Date("2026-07-01T10:00:00Z");
        const h = revalued({ balance: 26_000_000, flows: [{ at: t, amount: -5_000_000 }], updates: [{ at: at("2026-06-01"), amount: 5_000_000 }, { at: t, amount: 6_000_000 }] });
        // Measured against ₹2,50,000 (the update on the same instant comes after).
        assert.deepEqual(costBasis(h), { invested: 16_000_000, realisedGain: 1_000_000 });
    });
});

describe("openingFor (the basis edit)", () => {
    it("without redemptions it is the target less what went in, as before", () => {
        const h: BasisInput = { startingBalance: 0, balance: 30_000, flows: [{ at: at("2026-07-01"), amount: 30_000 }], updates: [] };
        assert.equal(openingFor(h, 2_00_000), 1_70_000);
        assert.equal(openingFor(h, 30_000), 0);
        assert.equal(openingFor(h, 29_999), "below");
    });

    it("after a partial redemption, the opening amount that gives the target", () => {
        const h = revalued({ balance: 20_000_000, flows: [{ at: at("2026-07-01"), amount: -5_000_000 }] });
        const opening = openingFor(h, 24_000_000);
        assert.equal(opening, 30_000_000);
        assert.equal(costBasis({ ...h, startingBalance: opening as number }).invested, 24_000_000);
        assert.equal(openingFor(h, 16_000_000), 20_000_000, "today's figure keeps the opening amount");
    });

    it("after a full redemption only today's figure is accepted", () => {
        const h = revalued({ balance: 1_000_000, flows: [{ at: at("2026-07-01"), amount: -25_000_000 }, { at: at("2026-08-01"), amount: 1_000_000 }] });
        assert.equal(openingFor(h, 1_000_000), 20_000_000);
        assert.equal(openingFor(h, 2_000_000), "redeemed");
    });
});

describe("the history at average cost", () => {
    it("a full redemption month: invested 0, realised kept, and no fall in growth", () => {
        const h = {
            id: "f", name: "F", createdAt: at("2026-05-10"),
            ...revalued({ balance: 0, flows: [{ at: at("2026-07-01"), amount: -25_000_000 }] }),
        };
        const t = holdingTrend(h, "Asia/Kolkata", at("2026-08-15"));
        assert.deepEqual(t.points.map((p) => [p.month, p.value, p.invested, p.realised]), [
            ["2026-05", 20_000_000, 20_000_000, 0],
            ["2026-06", 25_000_000, 20_000_000, 0],
            ["2026-07", 0, 0, 5_000_000],
            ["2026-08", 0, 0, 5_000_000],
        ]);
        assert.deepEqual(t.growth.map((g) => g.growth), [null, 5_000_000, 0, 0]);
    });
});

it("the app's copy is this file, byte for byte", () => {
    const app = readFileSync(path.resolve(__dirname, "../../../../packages/types/src/costBasis.ts"), "utf8");
    const api = readFileSync(path.resolve(__dirname, "costBasis.ts"), "utf8");
    assert.equal(app, api, "copy apps/api/src/services/costBasis.ts over packages/types/src/costBasis.ts");
});
