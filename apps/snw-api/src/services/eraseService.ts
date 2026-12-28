import type { Types } from "mongoose";
import type { EraseReply } from "../contract";
import { snwConnection } from "../config/db";
import { CURRENT_NOTICE_VERSION } from "../constants";
import ConsentLog from "../models/ConsentLog";
import User from "../models/User";
import { inTransaction } from "../utils/inTransaction";

/** Every collection that holds a user's data, by the name the erase reply uses. */
export const ERASED_COLLECTIONS: Record<keyof EraseReply["erased"], string> = {
    meals: "snw_meals",
    usualMeals: "snw_usualmeals",
    myFoods: "snw_myfoods",
    workouts: "snw_workouts",
    weights: "snw_weights",
    days: "snw_days",
    sessions: "snw_sessions",
    idempotencyRecords: "snw_idempotencyrecords",
};

/**
 * Collections that keep a `userId` after an erase, on purpose: the consent log is the proof of
 * consent and its withdrawal (user id, action, notice version, time, counts), and the request
 * log is the access log (route, status, time; a week). Neither holds anything the person typed.
 * A test fails when a model with `userId` is in neither list.
 */
export const KEPT_COLLECTIONS = ["snw_consentlogs", "snw_requestlogs"] as const;

/**
 * Withdraws consent and erases the account in one transaction: every collection above for this
 * user, then the user. Writes `withdrawn` and `erased` consent rows. Touches nothing of any
 * other user, and nothing outside the Snack n Sweat database.
 */
export const eraseUser = async (userId: Types.ObjectId): Promise<EraseReply> =>
    inTransaction(async (session) => {
        const db = snwConnection.db!;
        const erased = {} as EraseReply["erased"];
        for (const [name, collection] of Object.entries(ERASED_COLLECTIONS) as [keyof EraseReply["erased"], string][]) {
            const r = await db.collection(collection).deleteMany({ userId }, { session });
            erased[name] = r.deletedCount;
        }
        const user = await User.findOneAndDelete({ _id: userId }, { session, projection: { consent: 1 } }).lean();
        const noticeVersion = user?.consent?.noticeVersion ?? CURRENT_NOTICE_VERSION;
        const at = new Date();
        await ConsentLog.create([
            { userId, action: "withdrawn", noticeVersion, at },
            { userId, action: "erased", noticeVersion, at, counts: erased },
        ], { session, ordered: true });
        return { erased };
    });
