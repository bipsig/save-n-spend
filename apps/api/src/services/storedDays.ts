import type { ClientSession, Model } from "mongoose";
import Account from "../models/Account";
import Bill from "../models/Bill";
import Goal from "../models/Goal";
import { BILL_DAY, GOAL_DAY, START_DAY, dayWrite, needsDayWrite, recordDay, withStartDay, type DayKeys } from "../utils/calendarDays";
import { billDayUpdate, withBillDays } from "./billService";
import { log } from "../utils/logger";

// Writes the stored day of bills, goals and holdings that lack one or whose day an older API
// left behind (gaps rows 231 and 240): lazily when a list reads them, and for every record
// when the account's zone changes, in the zone they were saved in. Each write matches the
// instant it was worked out from, so a write that landed in between wins, and none moves
// `updatedAt`: an edit sheet opened before it still saves.

type Stored = { _id: unknown; settledDue?: string | null; dueDate?: Date; dueDay?: string | null; dueDayAt?: Date | null; anchorDay?: number | null } & Record<string, unknown>;
type Update = { $set: Record<string, unknown>; $unset?: Record<string, 1> };

const KINDS: { model: Model<any>; keys: DayKeys; filter: Record<string, unknown> }[] = [
    { model: Bill, keys: BILL_DAY, filter: {} },
    { model: Goal, keys: GOAL_DAY, filter: {} },
    { model: Account, keys: START_DAY, filter: { type: "investment" } },
];

/** The update that stores `doc`'s day as read in `from`, written as midnight in `to`. */
const dayUpdate = (doc: Stored, keys: DayKeys, from: string, to: string): Update => {
    if (keys === BILL_DAY) {
        const read = withBillDays(doc as Stored & { dueDate: Date }, from);
        return billDayUpdate(doc, read, to);
    }
    return { $set: dayWrite(keys, recordDay(doc, keys, from), to) };
};

const writes = (docs: Stored[], keys: DayKeys, from: string, to: string) =>
    docs.map((doc) => ({
        updateOne: {
            filter: { _id: doc._id, [keys.instant]: doc[keys.instant] ?? null },
            update: dayUpdate(doc, keys, from, to),
            timestamps: false,
        },
    }));

/**
 * Stores the day of each record in `docs` that needs one, read in `zone`: the lazy half.
 * A failure is logged and never fails the read that asked for it.
 */
export const storeMissingDays = async (model: Model<any>, keys: DayKeys, docs: object[], zone: string): Promise<void> => {
    const due = (docs as Stored[]).filter((doc) => needsDayWrite(doc, keys));
    if (!due.length) return;
    try {
        await model.bulkWrite(writes(due, keys, zone, zone), { ordered: false });
    } catch (err) {
        log({ source: "api", route: `storeMissingDays:${model.modelName}`, status: 500, message: (err as Error).message, stack: (err as Error).stack ?? null });
    }
};

/** Accounts as replied: a holding's start read as every reader does (`withStartDay`), stored
 *  first when it needs it. The zone is read only when a holding has a start. */
export const withStartDays = async <T extends object>(accounts: T[], zoneOf: () => Promise<string>): Promise<T[]> => {
    const dated = new Set(accounts.filter((a) => {
        const r = a as Stored;
        return r.type === "investment" && (r.investedSince || r.investedSinceDay);
    }));
    if (!dated.size) return accounts;
    const zone = await zoneOf();
    await storeMissingDays(Account, START_DAY, [...dated], zone);
    return accounts.map((a) => (dated.has(a) ? (withStartDay(a, zone) as T) : a));
};

/**
 * Re-anchors every bill, goal and holding of `userId` when the account's zone moves from
 * `from` to `to`: each keeps the day it named in `from`, now written as midnight in `to`.
 * Run in the same transaction as the zone change.
 */
export const reanchorDays = async (userId: string, from: string, to: string, session: ClientSession): Promise<void> => {
    for (const { model, keys, filter } of KINDS) {
        const docs = (await model.find({ userId, ...filter }).session(session).lean()) as Stored[];
        const dated = docs.filter((doc) => doc[keys.instant] || doc[keys.day]);
        if (dated.length) await model.bulkWrite(writes(dated, keys, from, to), { session, ordered: false });
    }
};
