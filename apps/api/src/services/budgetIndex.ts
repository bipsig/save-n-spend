import Budget, { BUDGET_INDEX_NAME, LEGACY_BUDGET_INDEX_NAME } from "../models/Budget";

// 2.9.0 lets a repeating budget and a one-month budget share a start month, which the old
// unique {userId, category, month} index refuses. Run once the database is connected; every
// step is safe to repeat and to run on a database that is already migrated.
//
// Order: rows saved before 2.9.0 get `repeat: false` (a missing field indexes as null, which
// would not collide with false), then the new index is built, and only then the old one goes,
// so at no point is a duplicate possible. While the old index exists no two rows share
// {userId, category, month}, so neither step can fail on existing data.

export type BudgetIndexResult = { backfilled: number; built: boolean; dropped: boolean };

export const migrateBudgetIndex = async (): Promise<BudgetIndexResult> => {
    const { modifiedCount } = await Budget.updateMany({ repeat: { $exists: false } }, { $set: { repeat: false, endMonth: null } }, { timestamps: false });
    const before = await Budget.collection.indexes().catch(() => []);
    const has = (name: string) => before.some((ix) => ix.name === name);
    let built = false;
    if (!has(BUDGET_INDEX_NAME)) {
        await Budget.collection.createIndex({ userId: 1, category: 1, month: 1, repeat: 1 }, { unique: true, name: BUDGET_INDEX_NAME });
        built = true;
    }
    let dropped = false;
    if (has(LEGACY_BUDGET_INDEX_NAME)) {
        await Budget.collection.dropIndex(LEGACY_BUDGET_INDEX_NAME);
        dropped = true;
    }
    return { backfilled: modifiedCount, built, dropped };
};

/** For the server's boot: logs and carries on, so a failure never stops the API. */
export const migrateBudgetIndexQuietly = async (): Promise<void> => {
    try {
        const r = await migrateBudgetIndex();
        if (r.backfilled || r.built || r.dropped) console.log(`Budget index migration: ${JSON.stringify(r)}`);
    }
    catch (err) {
        console.error(`Budget index migration failed: ${(err as Error).message}`);
    }
};
