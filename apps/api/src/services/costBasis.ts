// What's invested in a holding, at average cost (decision 12, gaps row 113). Pure, so it can be
// tested without a database.
//
// shortcut: the API can't load workspace packages at run time, so this file and
// packages/types/src/costBasis.ts (the app's, for a holding page with no hub figures) are the
// same byte for byte, and a test in costBasis.test.ts fails if they differ. No imports, so it
// compiles in both places. Drop the copy when the API build bundles workspace packages.
//
// Money in adds to the cost at face value. A redemption takes out the same share of the cost as
// of the value: redeeming ₹50,000 of a holding worth ₹2,50,000 removes a fifth of what's
// invested. Whatever the redemption fetched over that cost is realised gain, kept apart from the
// gain still in the holding (`value − invested`). Redeeming everything leaves invested at 0.
//
// The value before each redemption is the holding's value trail: today's balance less every
// later move and update. It doesn't depend on the opening amount, so the opening amount only
// scales the cost (see `openingFor`).

export type BasisInput = {
    /** The cost when the holding was added, paise. */
    startingBalance: number;
    /** Today's value, paise. */
    balance: number;
    /** Money in (+) and out (−), dated. */
    flows: { at: Date; amount: number }[];
    /** Value updates, signed. */
    updates: { at: Date; amount: number }[];
};

export type BasisStep = {
    at: Date;
    kind: "in" | "out" | "update";
    amount: number;
    /** The value, what's invested and the realised gain once this entry is applied. */
    value: number;
    invested: number;
    realised: number;
};

export type Basis = {
    /** The value the dated records don't explain: the gain the holding was added with. */
    opening: number;
    steps: BasisStep[];
    /** How much of the opening amount is still counted in `invested`, 0 to 1. */
    openingKept: number;
};

/** Every move and update in order, money before an update on the same instant. */
export const basisSteps = (h: BasisInput): Basis => {
    const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
    const opening = h.balance - (h.startingBalance + sum(h.flows) + sum(h.updates));
    const events = [
        ...h.flows.map((f) => ({ at: f.at, kind: (f.amount < 0 ? "out" : "in") as BasisStep["kind"], amount: f.amount, order: 0 })),
        ...h.updates.map((u) => ({ at: u.at, kind: "update" as const, amount: u.amount, order: 1 })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order);

    let value = h.startingBalance + opening;
    let invested = h.startingBalance;
    let realised = 0;
    let openingKept = 1;
    const steps = events.map(({ at, kind, amount }): BasisStep => {
        if (kind === "out") {
            const redeemed = -amount;
            // Nothing left to measure against (worth 0 or less): the whole cost goes with it.
            const share = value > 0 ? Math.min(1, redeemed / value) : 1;
            const cost = Math.round(invested * share);
            invested -= cost;
            realised += redeemed - cost;
            openingKept *= 1 - share;
        }
        else if (kind === "in") invested += amount;
        value += amount;
        return { at, kind, amount, value, invested, realised };
    });
    return { opening, steps, openingKept };
};

/** What's invested and the realised gain today. */
export const costBasis = (h: BasisInput): { invested: number; realisedGain: number } => {
    const { steps } = basisSteps(h);
    const last = steps[steps.length - 1];
    return { invested: last?.invested ?? h.startingBalance, realisedGain: last?.realised ?? 0 };
};

/** What's invested and realised before `end` (everything when `end` is null). */
export const basisBefore = (steps: BasisStep[], startingBalance: number, end: Date | null): { invested: number; realised: number } => {
    let at = { invested: startingBalance, realised: 0 };
    for (const s of steps) {
        if (end && s.at.getTime() >= end.getTime()) break;
        at = { invested: s.invested, realised: s.realised };
    }
    return at;
};

/**
 * The opening amount that makes today's invested `target`, for the basis edit. `below` when the
 * target is under what's been added since; `redeemed` when the opening amount was redeemed in
 * full, so no opening amount changes today's figure.
 */
export const openingFor = (h: BasisInput, target: number): number | "below" | "redeemed" => {
    if (target === costBasis(h).invested) return h.startingBalance;
    const { openingKept } = basisSteps(h);
    if (openingKept < 1e-12) return "redeemed";
    const rest = costBasis({ ...h, startingBalance: 0 }).invested;
    const opening = Math.round((target - rest) / openingKept);
    return opening < 0 ? "below" : opening;
};
