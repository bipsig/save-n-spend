import type { Model } from "mongoose";
import { AppError } from "../utils/AppError";

export type ReorderSpec<T> = {
    twice: string;
    notMine: [label: string, things: string];
    notWhole: string;
    /** Lists split into sets (categories): the set, as a filter, from one of the rows sent, the
     *  fields it reads, and the answer to ids from two sets. Without it the list is every row. */
    sets?: { scope: (row: T) => Record<string, unknown>; fields: string; notOneList: string };
};

/**
 * Writes one list's order: each id's position in `ids` becomes its `order`, from 0. The ids
 * must be exactly the live rows of one list (gaps row 130). A partial list would leave the
 * rows it omits on numbers that collide with the ones it sets, and rows from two sets would
 * rank themselves against numbers they are never compared with.
 *
 * shortcut: the checks and the write are not one transaction, so a row created between them
 * still lands on a number its list already uses; the createdAt tiebreak orders it. Move both
 * into `inTransaction` if that ever shows.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const reorder = async <T>(model: Model<any>, userId: string | undefined, ids: string[], spec: ReorderSpec<T>): Promise<number> => {
    if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) {
        throw AppError.badRequest(spec.twice);
    }

    const rows = (await model.find({ _id: { $in: ids }, userId, isArchived: false }, `_id ${spec.sets?.fields ?? ""}`).lean()) as unknown as T[];
    if (rows.length !== ids.length) {
        throw AppError.invalidReference("ids", ...spec.notMine);
    }

    const scope = { userId, isArchived: false, ...spec.sets?.scope(rows[0]) };
    if (spec.sets && (await model.countDocuments({ ...scope, _id: { $in: ids } })) !== ids.length) {
        throw AppError.badRequest(spec.sets.notOneList);
    }
    if ((await model.countDocuments(scope)) !== ids.length) {
        throw AppError.conflict(spec.notWhole);
    }

    await model.bulkWrite(ids.map((id, index) => ({
        updateOne: { filter: { _id: id, userId }, update: { $set: { order: index } } },
    })));
    return ids.length;
};
