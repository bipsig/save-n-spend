import type { ClientSession } from "mongoose";
import Bill from "../models/Bill";
import ExpectedIncome from "../models/ExpectedIncome";
import User from "../models/User";

/**
 * What archiving or deleting an account leaves pointing at it (gaps row 6): it stops being the
 * default, bills charged to it fall back to the default when paid, and an expected income into
 * it lands nowhere in particular (counted, as an unset bill account is). A SIP into a holding
 * that is archived is paused; one into a holding that is deleted goes with it. Returns how
 * many SIP bills were deleted.
 */
export const detachAccount = async (userId: string, accountId: unknown, how: "archive" | "delete", session: ClientSession): Promise<number> => {
    await User.updateOne({ _id: userId, "prefs.defaultAccount": accountId }, { $set: { "prefs.defaultAccount": null } }, { session });
    await Bill.updateMany({ userId, account: accountId }, { $unset: { account: 1 } }, { session });
    await ExpectedIncome.updateMany({ userId, account: accountId }, { $set: { account: null } }, { session });
    if (how === "delete") return (await Bill.deleteMany({ userId, toInvestment: accountId }, { session })).deletedCount ?? 0;
    await Bill.updateMany({ userId, toInvestment: accountId, pausedAt: null }, { $set: { pausedAt: new Date() } }, { session });
    return 0;
};
