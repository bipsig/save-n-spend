import type mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import Budget, { type IBudget } from "../models/Budget";
import { coveringRepeat, shiftMonth } from "./budgetMath";

// Writes for repeating budgets (decision 4 a). Each runs inside the caller's transaction and
// leaves past months as they were: a change from a month on splits the repeating row, so the
// months before it keep their limit in a row of their own.

type Id = string | mongoose.Types.ObjectId;

const rowsOf = (userId: Id, category: Id, session: ClientSession) =>
    Budget.find({ userId, category }).session(session);

/**
 * `limit` for `month` and every later month the category's budget covers. The repeating row
 * keeps its id (an older app's Undo sends the next PATCH to it), and a copy of it with the old
 * limit ends the month before. A one-month row for `month` gives way to the change.
 */
export const applyOnward = async (userId: Id, category: Id, month: string, limit: number, session: ClientSession): Promise<IBudget> => {
    const rows = await rowsOf(userId, category, session);
    const single = rows.find((r) => r.repeat !== true && r.month === month);
    const cover = coveringRepeat(rows, month);

    if (single && !cover) {
        single.set({ repeat: true, limit, endMonth: null });
        return single.save({ session });
    }
    if (single) await Budget.deleteOne({ _id: single._id }, { session });

    if (!cover) {
        const [created] = await Budget.create([{ userId, category, month, limit, repeat: true, endMonth: null }], { session });
        return created;
    }
    if (cover.month === month) {
        cover.limit = limit;
        return cover.save({ session });
    }
    const before = { month: cover.month, limit: cover.limit };
    // Moved first: the copy takes the old start month, which the unique index allows once.
    cover.set({ month, limit });
    const saved = await cover.save({ session });
    await Budget.create([{ userId, category, month: before.month, endMonth: shiftMonth(month, -1), limit: before.limit, repeat: true }], { session });
    return saved;
};

/** `limit` for `month` alone: the one-month row, made if there isn't one. */
export const applyMonth = async (userId: Id, category: Id, month: string, limit: number, session: ClientSession): Promise<IBudget> => {
    const single = (await rowsOf(userId, category, session)).find((r) => r.repeat !== true && r.month === month);
    if (single) {
        single.limit = limit;
        return single.save({ session });
    }
    const [created] = await Budget.create([{ userId, category, month, limit, repeat: false, endMonth: null }], { session });
    return created;
};

/** No budget for the category from `month` on; earlier months keep theirs. */
export const stopFrom = async (userId: Id, category: Id, month: string, session: ClientSession): Promise<void> => {
    for (const row of await rowsOf(userId, category, session)) {
        if (row.month >= month) await Budget.deleteOne({ _id: row._id }, { session });
        else if (row.repeat === true && (row.endMonth == null || row.endMonth >= month)) {
            row.endMonth = shiftMonth(month, -1);
            await row.save({ session });
        }
    }
};
